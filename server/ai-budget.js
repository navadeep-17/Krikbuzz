// Atomic shared admission: app restarts and replicas cannot multiply the daily API budget.
export function createRedisBudget(
  redis,
  { prefix = 'krikbuzz:ai:daily', now = Date.now, timeoutMs = 500 } = {},
) {
  return async (limit) => {
    if (!redis?.isReady)
      throw Object.assign(new Error('AI budget storage unavailable'), { retryable: false });
    const day = Math.floor(now() / 86400000),
      key = `${prefix}:${day}`;
    let timer;
    try {
      const count = await Promise.race([
        redis.eval(
          "local n=tonumber(redis.call('GET',KEYS[1]) or '0'); if n>=tonumber(ARGV[1]) then return -1 end; n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('PEXPIREAT',KEYS[1],ARGV[2]) end; return n",
          { keys: [key], arguments: [String(limit), String((day + 1) * 86400000 + 60000)] },
        ),
        new Promise((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error('AI budget check timed out')), timeoutMs);
        }),
      ]);
      if (count < 0)
        throw Object.assign(new Error('AI daily request budget reached'), {
          retryable: false,
          code: 'AI_BUDGET',
        });
      return count;
    } finally {
      clearTimeout(timer);
    }
  };
}
