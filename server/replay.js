// Snapshot watermark plus keyset batches preserve the complete legacy {balls:[...]} contract
// without building a multi-gigabyte array or holding a transaction for the transfer.
export async function streamBalls(
  db,
  req,
  res,
  matchId,
  since,
  watermark,
  { batchSize = 250, timeoutMs = 300000 } = {},
) {
  let cancelled = false;
  const abort = () => {
    cancelled = true;
  };
  res.on('close', abort);
  const timer = setTimeout(() => res.destroy(), timeoutMs);
  timer.unref();
  async function write(chunk) {
    if (cancelled) return false;
    if (res.write(chunk)) return true;
    return new Promise((resolve) => {
      const finish = (value) => {
        res.off('drain', drain);
        res.off('close', close);
        resolve(value);
      };
      const drain = () => finish(true),
        close = () => finish(false);
      res.once('drain', drain);
      res.once('close', close);
      if (res.destroyed) finish(false);
    });
  }
  try {
    res.type('json');
    await write('{"balls":[');
    let cursor = since,
      first = true;
    while (!cancelled && cursor < watermark) {
      const { rows } = await db.query(
        'SELECT seq,payload::text AS payload FROM balls WHERE match_id=$1 AND seq>$2 AND seq<=$3 ORDER BY seq LIMIT $4',
        [matchId, cursor, watermark, batchSize],
      );
      if (!rows.length) break;
      // The database already holds JSON text, so replay never parses and re-encodes it.
      const chunk = rows
        .map((row) => (typeof row.payload === 'string' ? row.payload : JSON.stringify(row.payload)))
        .join(',');
      if (!(await write((first ? '' : ',') + chunk))) break;
      first = false;
      cursor = rows.at(-1).seq;
    }
    if (!cancelled) res.end(']}');
  } catch (error) {
    if (res.headersSent) res.destroy();
    else throw error;
  } finally {
    clearTimeout(timer);
    res.off('close', abort);
  }
}
