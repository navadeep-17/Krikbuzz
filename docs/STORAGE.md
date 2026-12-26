# Storage and replay engineering

The committed `storage-benchmark.json` measures 100,000 synthetic deliveries in embedded PostgreSQL (PGlite), not a 1.4-million-row production benchmark. Heap: 191,152,128 bytes; indexes: 7,323,648 bytes; total: 198,549,504 bytes. Linear projection to 1.4 million rows is 2,779,693,056 bytes (~2.59 GiB), plus WAL, backups, replication, free-space headroom and update bloat. Uncompressed JSON wire projection is ~1.48 GB. Sample innings have no wickets; real payload sizes vary. Reserve at least twice projected live-table space before considering WAL/backups.

All three recorded EXPLAIN ANALYZE plans use indexes: primary `(match_id,seq)` for head/tail replay and `(match_id,innings,seq DESC)` for historical innings. Embedded timings are not Railway performance claims. Run `BENCH_DATABASE_URL=<dedicated PostgreSQL URL> BENCH_ROWS=1400000 BENCH_REPORT=docs/production-benchmark.json npm run bench:storage` for full-scale evidence. The script uses temporary tables and never modifies application tables, but consumes significant resources; use a dedicated database. Measure concurrent writes, cold caches, WAL/bloat and network throughput separately.

HTTP replay streams the unchanged `{balls:[...]}` response in batches of 250 through a fixed starting watermark. Backpressure stops additional reads. Disconnect cancels further batches; five-minute transfer deadline and four concurrent streams bound server resources. No ball records are deleted. Very slow full-history downloads may time out and must retry; normal clients should supply their last sequence. Browser parsing of a complete historical response still costs client memory. WebSocket replay uses 500-row batches, shared concurrent reads and event-loop yields.

Completed AI jobs are retained for 24 hours and removed in batches of at most 1,000/minute. Existing completed jobs without timestamps receive a retention timestamp in bounded batches. Failed/pending jobs and ball history remain. Expired login sessions are also pruned. PostgreSQL autovacuum must remain enabled; deletion reuses space rather than immediately shrinking the volume.

For an already populated production database, prebuild new indexes with CREATE INDEX CONCURRENTLY outside a transaction before deploying. The startup schema uses ordinary CREATE INDEX IF NOT EXISTS for fresh installations and can otherwise block writes while an absent index is built. Names/definitions: balls_innings_seq on balls(match_id,innings,seq DESC); predictions_settlement on predictions(match_id,innings,over_no) WHERE points IS NULL AND NOT cancelled; ai_jobs_completed_retention on ai_jobs(finished_at) WHERE status='done'. Add finished_at before its index. Check EXPLAIN and index validity afterward.

## Update, 26 December 2026

Balls now carry the target, dismissal, partnership and extras detail. On real PostgreSQL 19, 719 balls took 1,523,712 bytes including indexes: about 2,120 bytes each, against 1,985 in the older benchmark. JSON averages 2,424 characters a ball on the wire. Replay streams allow 100 at once per process, up from four, and the database text is sent without parsing.

Failed AI jobs are removed after seven days and wicket alerts after one.
