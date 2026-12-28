export function periodStart(period: string, now = new Date()) {
  const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Karachi" }).format(now);
  const day = new Date(date + "T00:00:00Z");
  if (period === "This week") day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  if (period === "This month") day.setUTCDate(1);
  return day.toISOString().slice(0, 10);
}
