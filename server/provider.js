function boundedInteger(value, fallback, min, max) {
  const number = value === undefined ? fallback : Number(value);
  if (!Number.isInteger(number) || number < min || number > max)
    throw new Error('Invalid AI timeout, concurrency or daily request limit.');
  return number;
}
// Two lanes share one provider. Interactive work (moderation, questions) has a fan waiting, so
// background commentary may use at most this share of the budget and of the concurrency, and
// its failures never open the breaker that chat depends on.
const BACKGROUND_SHARE = 0.7;
const BREAKER_MS = 15000;

const MAX_QUEUED = 200;
const QUEUE_WAIT_MS = 5000;

export function createProvider({
  provider = process.env.AI_PROVIDER || 'gemini',
  key,
  model = process.env.AI_MODEL || 'gemini-3.5-flash-lite',
  fallbackModel = process.env.AI_FALLBACK_MODEL || '',
  baseURL = process.env.AI_BASE_URL,
  request = fetch,
  timeout = process.env.AI_TIMEOUT_MS,
  maxTimeoutMs = 30000,
  concurrency = process.env.AI_MAX_CONCURRENT,
  dailyLimit = process.env.AI_DAILY_REQUEST_LIMIT,
  now = Date.now,
  budget,
} = {}) {
  key ??= provider === 'gemini' ? process.env.GEMINI_API_KEY : process.env.AI_API_KEY;
  timeout = boundedInteger(timeout, 2500, 10, 30000);
  maxTimeoutMs = boundedInteger(maxTimeoutMs, 30000, 10, 30000);
  concurrency = boundedInteger(concurrency, 8, 1, 32);
  dailyLimit = boundedInteger(dailyLimit, 5000, 0, 1000000);
  const cache = new Map(),
    inflight = new Map(),
    lanes = {
      interactive: { failureUntil: 0, active: 0, max: concurrency, limit: dailyLimit },
      background: {
        failureUntil: 0,
        active: 0,
        max: Math.max(1, Math.floor(concurrency / 2)),
        limit: Math.floor(dailyLimit * BACKGROUND_SHARE),
      },
    };
  let day = Math.floor(now() / 86400000),
    dailyRequests = 0,
    activeModel = model;
  const latencies = [];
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
    invalidResponses: 0,
    lastStatus: null,
  };
  const tokenCount = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : 0);
  const totalActive = () => lanes.interactive.active + lanes.background.active;

  async function reserve(limit) {
    const current = Math.floor(now() / 86400000);
    if (current !== day) {
      day = current;
      dailyRequests = 0;
    }
    if (!budget && dailyRequests >= limit) {
      counters.rejected++;
      throw Object.assign(new Error('AI daily request budget reached'), {
        retryable: false,
        code: 'AI_BUDGET',
      });
    }
    if (budget) {
      try {
        dailyRequests = await budget(limit);
      } catch (error) {
        counters.rejected++;
        throw Object.assign(error, { code: error.code || 'AI_BUDGET' });
      }
    } else dailyRequests++;
    counters.requests++;
  }

  function buildRequest(system, data, { maxTokens, temperature }) {
    const input = JSON.stringify(data);
    if (provider === 'gemini')
      return {
        url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(activeModel)}:generateContent`,
        headers: { 'x-goog-api-key': key },
        body: {
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: input }] }],
          generationConfig: {
            temperature,
            maxOutputTokens: maxTokens,
            responseMimeType: 'application/json',
          },
        },
      };
    const root =
      baseURL ||
      (provider === 'groq' ? 'https://api.groq.com/openai/v1' : 'https://openrouter.ai/api/v1');
    return {
      url: `${root.replace(/\/$/, '')}/chat/completions`,
      headers: { Authorization: `Bearer ${key}` },
      body: {
        model: activeModel,
        temperature,
        max_tokens: maxTokens,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: input },
        ],
      },
    };
  }

  function readBody(body) {
    const gemini = provider === 'gemini',
      usage = gemini ? body.usageMetadata : body.usage;
    if (usage) {
      counters.usageResponses++;
      counters.inputTokens += tokenCount(gemini ? usage.promptTokenCount : usage.prompt_tokens);
      counters.outputTokens += tokenCount(
        gemini ? usage.candidatesTokenCount : usage.completion_tokens,
      );
      counters.thoughtTokens += tokenCount(
        gemini ? usage.thoughtsTokenCount : usage.completion_tokens_details?.reasoning_tokens,
      );
      counters.totalTokens += tokenCount(gemini ? usage.totalTokenCount : usage.total_tokens);
    } else counters.missingUsageResponses++;
    const raw = gemini
      ? body.candidates?.[0]?.content?.parts
          ?.filter((p) => !p.thought)
          .map((p) => p.text || '')
          .join('')
      : body.choices?.[0]?.message?.content;
    if (typeof raw !== 'string') throw new Error('AI returned no structured content');
    return JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, ''));
  }

  async function attemptOnce(system, data, options) {
    const { url, headers, body } = buildRequest(system, data, options);
    const started = performance.now();
    const response = await request(url, {
      method: 'POST',
      signal: AbortSignal.timeout(Math.min(options.timeoutMs || timeout, maxTimeoutMs)),
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    counters.lastStatus = response.status;
    if (!response.ok) {
      if (response.status === 429) counters.quotaResponses++;
      const retryAfter = Number(response.headers.get('retry-after')) * 1000;
      throw Object.assign(new Error('AI provider unavailable'), {
        // Retrying a quota rejection at once only burns more quota.
        retryable: response.status >= 500,
        status: response.status,
        coolDownMs: Math.min(Math.max(retryAfter || 0, BREAKER_MS), 120000),
      });
    }
    const parsed = await response.json();
    counters.successfulResponses++;
    latencies.push(performance.now() - started);
    if (latencies.length > 200) latencies.shift();
    let value;
    try {
      value = readBody(parsed);
      if (options.validate && !options.validate(value)) throw new Error('schema mismatch');
    } catch {
      counters.invalidResponses++;
      throw Object.assign(new Error('Invalid AI response schema'), { invalid: true });
    }
    return value;
  }

  // A roomful of fans posting at once waits a moment for a slot instead of being refused.
  // Background work never waits here: its jobs are durable and simply try again.
  const waiting = [];
  const hasSlot = (lane) => totalActive() < concurrency && lane.active < lane.max;
  function acquire(lane) {
    if (hasSlot(lane) && !waiting.length) {
      lane.active++;
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const entry = { lane, resolve };
      entry.timer = setTimeout(() => {
        waiting.splice(waiting.indexOf(entry), 1);
        counters.rejected++;
        reject(new Error('AI concurrency limit reached'));
      }, QUEUE_WAIT_MS);
      waiting.push(entry);
    });
  }
  function release(lane) {
    lane.active--;
    while (waiting.length && hasSlot(waiting[0].lane)) {
      const entry = waiting.shift();
      clearTimeout(entry.timer);
      entry.lane.active++;
      entry.resolve();
    }
  }

  async function execute(system, data, cacheKey, options) {
    const lane = lanes[options.lane];
    await acquire(lane);
    try {
      if (now() < lane.failureUntil) throw new Error('AI temporarily unavailable');
      for (let attempt = 0; attempt < 2; attempt++) {
        // Budget exhaustion is not a provider failure: it never retries or opens the breaker.
        await reserve(lane.limit);
        try {
          const value = await attemptOnce(system, data, options);
          if (cacheKey) {
            if (cache.size >= 1000) cache.delete(cache.keys().next().value);
            cache.set(cacheKey, { value, expires: now() + options.ttlMs });
          }
          return value;
        } catch (error) {
          counters.errors++;
          if (error.name === 'TimeoutError' || error.name === 'AbortError') counters.timeouts++;
          // A retired or restricted model answers 404/403. Move to the configured alternative.
          if (
            (error.status === 404 || error.status === 403) &&
            fallbackModel &&
            activeModel !== fallbackModel
          ) {
            activeModel = fallbackModel;
            continue;
          }
          if (attempt === 1 || error.retryable === false) {
            // A reachable provider that answered badly is not an outage.
            if (!error.invalid) lane.failureUntil = now() + (error.coolDownMs || BREAKER_MS);
            throw error;
          }
          await new Promise((resolve) => setTimeout(resolve, 100 + Math.random() * 100));
        }
      }
      throw new Error('AI provider unavailable');
    } finally {
      release(lane);
    }
  }

  return {
    enabled: Boolean(key),
    get model() {
      return activeModel;
    },
    metrics() {
      const sorted = [...latencies].sort((a, b) => a - b);
      const open = (lane) => now() < lane.failureUntil;
      return {
        ...counters,
        provider,
        model: activeModel,
        active: totalActive(),
        cacheEntries: cache.size,
        dailyRequests,
        dailyLimit,
        backgroundLimit: lanes.background.limit,
        budgetScope: budget ? 'shared-redis' : 'per-process',
        latencyMs: {
          p50: Math.round(sorted[Math.floor(sorted.length * 0.5)] || 0),
          p95: Math.round(sorted[Math.floor(sorted.length * 0.95)] || 0),
        },
        circuitOpen: open(lanes.interactive),
        backgroundCircuitOpen: open(lanes.background),
      };
    },
    /** options: validate, lane ('interactive' | 'background'), ttlMs, maxTokens, temperature, timeoutMs */
    json(system, data, cacheKey, options = {}) {
      options = {
        lane: 'interactive',
        ttlMs: 600000,
        maxTokens: 512,
        temperature: 0,
        ...options,
      };
      const lane = lanes[options.lane];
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
      if (now() < lane.failureUntil) return Promise.reject(new Error('AI temporarily unavailable'));
      const full = options.lane === 'interactive' ? waiting.length >= MAX_QUEUED : !hasSlot(lane);
      if (full) {
        counters.rejected++;
        return Promise.reject(new Error('AI concurrency limit reached'));
      }
      const result = execute(system, data, cacheKey, options);
      if (cacheKey) {
        inflight.set(cacheKey, result);
        void result.finally(() => inflight.delete(cacheKey)).catch(() => {});
      }
      return result;
    },
  };
}
