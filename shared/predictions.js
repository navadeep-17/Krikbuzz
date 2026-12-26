// Match-phase rules shared by the API, the simulator and the client, so all three
// always agree on when an innings has ended and which over is open for predictions.
export const BALLS_PER_INNINGS = 120;

export function inningsOver(state) {
  return (
    state.legalBalls >= BALLS_PER_INNINGS ||
    state.wickets >= 10 ||
    (Number.isInteger(state.target) && state.runs >= state.target)
  );
}

export function predictionWindow(state, lastDeliveryOver = state.deliveryOver || 0) {
  if (inningsOver(state)) return { innings: state.innings + 1, over: 1 };
  const currentOver = Math.floor(state.legalBalls / 6) + 1;
  const started = state.legalBalls % 6 !== 0 || lastDeliveryOver >= currentOver;
  const over = currentOver + Number(started);
  return over > 20 ? { innings: state.innings + 1, over: 1 } : { innings: state.innings, over };
}

// Innings numbers increase forever. Each consecutive pair is one T20 match.
export const matchOf = (innings) => ({
  matchNo: Math.ceil(innings / 2),
  leg: innings % 2 ? 1 : 2,
});
