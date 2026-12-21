export const matchId = 'demo';
export const apiRoot = `/api/matches/${matchId}`;
export const readStorage = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
};
export const overLabel = (n) => `${Math.floor(n / 6)}.${n % 6}`;
