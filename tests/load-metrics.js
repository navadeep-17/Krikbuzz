// Trust locally observed connection times, never the server's replay label.
export function deliveryLatency(ball, receivedAt, connectedAt) {
  const created = Date.parse(ball.createdAt);
  if (!Number.isFinite(created)) throw Error('Delivery timestamp is invalid');
  if (created > receivedAt + 100) throw Error('Server/client clock skew exceeds 100ms');
  return created >= connectedAt ? Math.max(0, receivedAt - created) : null;
}
