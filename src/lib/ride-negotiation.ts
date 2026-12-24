export function validOfferFare(value: number, minimum: number) {
  return Number.isInteger(value) && value >= Math.max(1, minimum) && value <= 2147483647;
}
export function adjustOfferFare(value: number, fallback: number, delta: number, minimum: number) {
  const base = validOfferFare(value, minimum) ? value : fallback;
  return Math.min(2147483647, Math.max(Math.ceil(minimum), 1, base + delta));
}
export function canAcceptQuote(state: string, expiresAt: string, now = Date.now()) {
  return state === "driver_quoted" && Date.parse(expiresAt) > now;
}