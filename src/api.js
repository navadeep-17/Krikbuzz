export async function api(
  path,
  { body, token, method, signal, timeoutMs = 8000, request = fetch } = {},
) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  else signal?.addEventListener('abort', abort, { once: true });
  let timedOut = false;
  const deadline = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const response = await request(path, {
      signal: controller.signal,
      method: method || (body ? 'POST' : 'GET'),
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json().catch(() => null);
    if (!response.ok)
      throw Object.assign(
        new Error(data?.error || 'Service temporarily unavailable. Please retry.'),
        { status: response.status },
      );
    if (data === null) throw new Error('The server returned an unreadable response. Please retry.');
    return data;
  } catch (error) {
    if (timedOut) throw new Error('The request timed out. Please retry.');
    if (error.name === 'TypeError')
      throw new Error('Could not reach Krikbuzz. Check your connection and retry.');
    throw error;
  } finally {
    clearTimeout(deadline);
    signal?.removeEventListener('abort', abort);
  }
}
