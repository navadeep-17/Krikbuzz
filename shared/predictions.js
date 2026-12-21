// One definition of the prediction window for the API, score events and client.
export function predictionWindow(state, lastDeliveryOver = state.deliveryOver || 0) {
  if (state.legalBalls >= 120 || state.wickets >= 10)
    return { innings: state.innings + 1, over: 1 };
  const currentOver = Math.floor(state.legalBalls / 6) + 1;
  const started = state.legalBalls % 6 !== 0 || lastDeliveryOver >= currentOver;
  const over = currentOver + Number(started);
  return over > 20 ? { innings: state.innings + 1, over: 1 } : { innings: state.innings, over };
}
