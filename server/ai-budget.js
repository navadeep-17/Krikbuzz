// Atomic shared admission: restarts and replicas cannot multiply the daily API budget.
// While Redis is down each process may spend a small local allowance, so a cache outage does
// not silence moderation, yet cannot run up an unbounded bill either.
export function createRedisBudget(
  redis,
  {
    prefix = 'krikbuzz:ai:daily',
    now = Date.now,
    timeoutMs = 500,
    outageAllowance = Number(process.env.AI_REDIS_OUTAGE_ALLOWANCE || 200),
  } = {},
) {
  let localDay = 0,
    localCount = 0;
  const exhausted = () =>
    Object.assign(new Error('AI daily request budget reached'), {
      retryable: false,
      code: 'AI_BUDGET',
    });
  function spendLocally(limit, day) {
    if (day !== localDay) {
      localDay = day;
      localCount = 0;
    }
    if (localCount >= Math.min(limit, outageAllowance)) throw exhausted();
    return ++localCount;
  }
  return async (limit) => {
    const day = Math.floor(now() / 86400000),
      key = `${prefix}:${day}`;
    if (!redis?.isReady) return spendLocally(limit, day);
    let timer, count;
    try {
      count = await Promise.race([
        redis.eval(
          "local n=tonumber(redis.call('GET',KEYS[1]) or '0'); if n>=tonumber(ARGV[1]) then return -1 end; n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('PEXPIREAT',KEYS[1],ARGV[2]) end; return n",
          { keys: [key], arguments: [String(limit), String((day + 1) * 86400000 + 60000)] },
        ),
        new Promise((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error('AI budget check timed out')), timeoutMs);
        }),
      ]);
    } catch {
      return spendLocally(limit, day);
    } finally {
      clearTimeout(timer);
    }
    if (count < 0) throw exhausted();
    return count;
  };
}
