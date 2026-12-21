export function createProvider({
  provider = process.env.AI_PROVIDER || 'gemini',
  key,
  model = process.env.AI_MODEL || 'gemini-2.5-flash-lite',
  baseURL = process.env.AI_BASE_URL,
  request = fetch,
  timeout = Number(process.env.AI_TIMEOUT_MS || 2500),
} = {}) {
  key ??= provider === 'gemini' ? process.env.GEMINI_API_KEY : process.env.AI_API_KEY;
  const cache = new Map();
  let failureUntil = 0;
  return {
    enabled: Boolean(key),
    model,
    async json(system, data, cacheKey) {
      const cached = cache.get(cacheKey);
      if (cached && cached.expires > Date.now()) return cached.value;
      if (!key) throw new Error('AI is not configured');
      if (Date.now() < failureUntil) throw new Error('AI temporarily unavailable');
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const isGemini = provider === 'gemini';
          const url = isGemini
            ? `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
            : `${(baseURL || (provider === 'groq' ? 'https://api.groq.com/openai/v1' : 'https://openrouter.ai/api/v1')).replace(/\/$/, '')}/chat/completions`;
          const response = await request(url, {
            method: 'POST',
            signal: AbortSignal.timeout(timeout),
            headers: {
              'Content-Type': 'application/json',
              ...(isGemini ? { 'x-goog-api-key': key } : { Authorization: `Bearer ${key}` }),
            },
            body: JSON.stringify(
              isGemini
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
          if (!response.ok) {
            const e = new Error('AI provider unavailable');
            e.retryable = response.status === 429 || response.status >= 500;
            throw e;
          }
          const result = await response.json();
          const raw = isGemini
            ? result.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('')
            : result.choices?.[0]?.message?.content;
          const value = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, ''));
          if (cacheKey) {
            if (cache.size >= 1000) cache.delete(cache.keys().next().value);
            cache.set(cacheKey, { value, expires: Date.now() + 600_000 });
          }
          return value;
        } catch (e) {
          if (attempt === 1 || e.retryable === false) {
            failureUntil = Date.now() + 15_000;
            throw e;
          }
          await new Promise((r) => setTimeout(r, 100 + Math.random() * 100));
        }
      }
    },
  };
}
