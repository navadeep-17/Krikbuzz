# Interview preparation

Short answers that match the code, with the place to open if asked to show it.

**1. Walk me through the architecture.**
One Node service serves the React client, the API and a WebSocket. PostgreSQL is the source of truth, Redis carries messages between processes and shared limits, Gemini helps with language. Every process can bowl, fan out and run workers; there is no leader. `server/app.js`

**2. What happens when a fan loses connection?**
The browser keeps the last sequence it applied and reconnects with `since=N`. The hub reads everything after N from PostgreSQL and sends it in order before live balls. The cursor is saved, so a reload resumes too. `server/hub.js`, `src/hooks/useLive.js`

**3. How do you prevent duplicates?**
`(match_id, seq)` is the primary key. The hub never sends a sequence at or below a socket's cursor, and the client ignores one if it arrives.

**4. How do you guarantee order when a live ball arrives during replay?**
It is not sent. It marks the socket dirty, and the pump reads the log again. Live balls are sent directly only when they are exactly `cursor + 1`.

**5. How does prediction locking work?**
A pick and a ball take the same `FOR UPDATE` lock on the match row. If the ball wins, the pick sees the over has started and gets a 409. An extra closes the over too. `server/routes/predictions.js`

**6. What stops a double prediction?**
A unique constraint on match, user, innings and over. In the test, ten simultaneous requests across two processes give one 201.

**7. How are points scored?**
In the transaction that ends the over: 10 for the right range, 3 for the neighbour, 0 for the far end, in one `UPDATE`. Overs never bowled are void. Totals are summed from picks, so they cannot drift. `server/engine.js`

**8. How do you stop the AI making up facts?**
It never supplies one. For commentary it writes `{batter}`, not a name, and code fills it in. For questions it picks a lookup and code runs it. A guard rejects plans containing anything the fan did not ask. `server/commentary.js`, `server/intents.js`

**9. How does moderation work?**
A local screen catches masked and Hinglish, Hindi and Telugu abuse at once, then the model decides the rest. Only an explicit allow is posted. The local list is limited, and the model's quality has not been measured with a real key.

**10. What if Gemini is down?**
Scores do not notice. Commentary uses our templates, Ask uses the parser, chat returns 503 and posts nothing, signup works with the name withheld. Moderation has its own circuit breaker, so failing commentary cannot trip it. `server/provider.js`

**11. What if Redis is down?**
A poll of PostgreSQL every 500 ms keeps scores moving on every replica. Rate limits fall back to each process. Chat reaches other replicas after Redis returns, when clients are told to resync.

**12. What if PostgreSQL is down?**
The score pauses and health reports 503. We do not invent balls we cannot store. When it returns, play continues at the next sequence.

**13. How does the simulator run on two instances without bowling twice?**
Both try. The row lock lets one in, and it moves `next_ball_at`, so the other finds nothing due. The database clock decides, not the servers' clocks.

**14. What about 100,000 fans?**
Not tested; I have measured 600 locally. Bandwidth goes first, about 100 MB a second with full scores, so I would send deltas, then add hub processes, then keep recent balls in memory for reconnect storms.

**15. And a million?**
Stop holding every socket ourselves. Publish balls to an edge broadcast service and keep this as the source of truth, replay and write API.

**16. Why this stack?**
The hard parts are ordering and locking, which PostgreSQL does well. Node handles many idle sockets cheaply and shares the cricket rules with the browser. One service is cheaper and avoids cross-origin problems.

**17. What did you trade away?**
Smaller messages for simple replay, colourful AI prose for prose that cannot be wrong, and a guaranteed alert for one that never repeats. The token is in `localStorage`, which makes blocking script injection essential.

**18. What does the AI cost?**
Ordinary balls reuse stored wording. Only wickets, innings endings, chat, new names and unusual questions cost a request. My estimate is well under a dollar a day before fan traffic, and a hard daily cap applies. It is an estimate, not a bill. `DEPLOYMENT.md`

**19. How does offline work?**
The service worker caches the built client under a version hash. The score, 60 balls and the innings are in `localStorage` with a saved time. API responses are never cached, and predictions are disabled offline. `public/sw.js`

**20. How do wicket alerts work with the app closed?**
Web Push. The alert is queued in the ball's transaction, claimed once, encrypted for each browser and sent to its push service, which wakes the service worker. Tested with real encryption and a stand-in for the push service, not yet on a physical phone. `server/push.js`

## Be ready to say

- The project was built with AI assistance. Know the hub, the engine and the prediction route well enough to change them live.
- What is unproven: real Gemini behaviour, public latency, physical devices.
