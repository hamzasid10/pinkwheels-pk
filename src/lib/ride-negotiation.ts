export function fareBounds(recommended: number, configuredMinimum: number) {
  return { minimum: Math.max(1, Math.ceil(configuredMinimum), Math.ceil(recommended * 0.8)), maximum: Math.min(2147483647, Math.floor(recommended * 1.2)) };
}
export function validOfferFare(value: number, minimum: number, maximum = 2147483647) {
  return Number.isInteger(value) && value >= Math.max(1, minimum) && value <= maximum;
}
export function adjustOfferFare(value: number, fallback: number, delta: number, minimum: number, maximum = 2147483647) {
  const base = validOfferFare(value, minimum, maximum) ? value : fallback;
  return Math.min(maximum, Math.max(Math.ceil(minimum), 1, base + delta));
}
export function canAcceptQuote(state: string, expiresAt: string, now = Date.now()) {
  return state === "driver_quoted" && Date.parse(expiresAt) > now;
}