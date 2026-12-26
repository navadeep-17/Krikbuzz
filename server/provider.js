function boundedInteger(value, fallback, min, max) {
  const number = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(number) || number < min || number > max)
    throw new Error('Invalid AI timeout, concurrency or daily request limit.');
  return number;
}
export function createProvider({
  provider = process.env.AI_PROVIDER || 'gemini',
  key,
  model = process.env.AI_MODEL || 'gemini-2.5-flash-lite',
  baseURL = process.env.AI_BASE_URL,
  request = fetch,
  timeout = process.env.AI_TIMEOUT_MS,
  concurrency = process.env.AI_MAX_CONCURRENT,
  dailyLimit = process.env.AI_DAILY_REQUEST_LIMIT,
  now = Date.now,
  budget,
} = {}) {
  key ??= provider === 'gemini' ? process.env.GEMINI_API_KEY : process.env.AI_API_KEY;
  timeout = boundedInteger(timeout, 2500, 10, 30000);
  concurrency = boundedInteger(concurrency, 8, 1, 32);
  dailyLimit = boundedInteger(dailyLimit, 5000, 0, 1000000);
  const cache = new Map(),
    inflight = new Map();
  let failureUntil = 0,
    active = 0,
    day = Math.floor(now() / 86400000),
    dailyRequests = 0;
  const counters = {
    requests: 0,
    cacheHits: 0,
    coalesced: 0,
    errors: 0,
    rejected: 0,
    successfulResponses: 0,
    usageResponses: 0,
    missingUsageResponses: 0,
    inputTokens: 0,
    outputTokens: 0,
    thoughtTokens: 0,
    totalTokens: 0,
    timeouts: 0,
    quotaResponses: 0,
    lastStatus: null,
  };
  const tokenCount = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0);
  async function reserve() {
    const current = Math.floor(now() / 86400000);
    if (current !== day) {
      day = current;
      dailyRequests = 0;
    }
    if (!budget && dailyRequests >= dailyLimit) {
      counters.rejected++;
      throw Object.assign(new Error('AI daily request budget reached'), {
        retryable: false,
        code: 'AI_BUDGET',
      });
    }
    if (budget) {
      try {
        dailyRequests = await budget(dailyLimit);
      } catch (error) {
        counters.rejected++;
        throw error;
      }
    } else dailyRequests++;
    counters.requests++;
  }
  async function execute(system, data, cacheKey, validate) {
    active++;
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        // Budget exhaustion is not a provider failure and must not consume a retry.
        await reserve();
        try {
          const gemini = provider === 'gemini';
          const url = gemini
            ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
            : `${(baseURL || (provider === 'groq' ? 'https://api.groq.com/openai/v1' : 'https://openrouter.ai/api/v1')).replace(/\/$/, '')}/chat/completions`;
          const response = await request(url, {
            method: 'POST',
            signal: AbortSignal.timeout(timeout),
            headers: {
              'Content-Type': 'application/json',
              ...(gemini ? { 'x-goog-api-key': key } : { Authorization: `Bearer ${key}` }),
            },
            body: JSON.stringify(
              gemini
                ? {
                    systemInstruction: { parts: [{ text: system }] },
                    contents: [{ role: 'user', parts: [{ text: JSON.stringify(data) }] }],
                    generationConfig: {
                      temperature: 0,
                      maxOutputTokens: 256,
                      responseMimeType: 'application/json',
                    },
                  }
                : {
                    model,
                    temperature: 0,
                    max_tokens: 256,
                    response_format: { type: 'json_object' },
                    messages: [
                      { role: 'system', content: system },
                      { role: 'user', content: JSON.stringify(data) },
                    ],
                  },
            ),
          });
          counters.lastStatus = response.status;
          if (response.status === 429) counters.quotaResponses++;
          if (!response.ok)
            throw Object.assign(new Error('AI provider unavailable'), {
              retryable: response.status === 429 || response.status >= 500,
              status: response.status,
            });
          const body = await response.json();
          counters.successfulResponses++;
          const usage = gemini ? body.usageMetadata : body.usage;
          if (usage) {
            counters.usageResponses++;
            counters.inputTokens += tokenCount(
              gemini ? usage.promptTokenCount : usage.prompt_tokens,
            );
            counters.outputTokens += tokenCount(
              gemini ? usage.candidatesTokenCount : usage.completion_tokens,
            );
            counters.thoughtTokens += tokenCount(
              gemini ? usage.thoughtsTokenCount : usage.completion_tokens_details?.reasoning_tokens,
            );
            counters.totalTokens += tokenCount(gemini ? usage.totalTokenCount : usage.total_tokens);
          } else counters.missingUsageResponses++;
          const raw = gemini
            ? body.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('')
            : body.choices?.[0]?.message?.content;
          if (typeof raw !== 'string') throw new Error('AI returned no structured content');
          const value = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, ''));
          if (validate && !validate(value)) throw new Error('Invalid AI response schema');
          if (cacheKey) {
            if (cache.size >= 1000) cache.delete(cache.keys().next().value);
            const ttl = cacheKey.startsWith('commentary:') ? 21600000 : 600000;
            cache.set(cacheKey, { value, expires: now() + ttl });
          }
          return value;
        } catch (error) {
          counters.errors++;
          if (error.name === 'TimeoutError' || error.name === 'AbortError') counters.timeouts++;
          if (attempt === 1 || error.retryable === false) {
            failureUntil = now() + 15000;
            throw error;
          }
          await new Promise((resolve) => setTimeout(resolve, 100 + Math.random() * 100));
        }
      }
    } finally {
      active--;
    }
  }
  return {
    enabled: Boolean(key),
    model,
    metrics() {
      return {
        ...counters,
        active,
        cacheEntries: cache.size,
        dailyRequests,
        dailyLimit,
        budgetScope: budget ? 'shared-redis' : 'per-process',
        circuitOpen: now() < failureUntil,
      };
    },
    json(system, data, cacheKey, { validate } = {}) {
      const cached = cache.get(cacheKey);
      if (cached && cached.expires > now()) {
        counters.cacheHits++;
        return Promise.resolve(cached.value);
      }
      if (!key) return Promise.reject(new Error('AI is not configured'));
      if (cacheKey && inflight.has(cacheKey)) {
        counters.coalesced++;
        return inflight.get(cacheKey);
      }
      if (now() < failureUntil) return Promise.reject(new Error('AI temporarily unavailable'));
      if (active >= concurrency) {
        counters.rejected++;
        return Promise.reject(new Error('AI concurrency limit reached'));
      }
      const result = execute(system, data, cacheKey, validate);
      if (cacheKey) {
        inflight.set(cacheKey, result);
        void result.finally(() => inflight.delete(cacheKey)).catch(() => {});
      }
      return result;
    },
  };
}
