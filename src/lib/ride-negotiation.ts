export function validOfferFare(value: number, minimum: number) {
  return Number.isInteger(value) && value >= Math.max(1, minimum) && value <= 2147483647;
}
export function canAcceptQuote(state: string, expiresAt: string, now = Date.now()) {
  return state === "driver_quoted" && Date.parse(expiresAt) > now;
}