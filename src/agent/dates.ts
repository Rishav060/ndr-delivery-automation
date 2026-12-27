/** TMS rule: today to 3 days ahead in IST, never Sunday. */
const DAY = 86_400_000;
const ist = (now: Date) => new Date(now.getTime() + 5.5 * 3_600_000);

export const dateAt = (now: Date, offset: number) => new Date(ist(now).getTime() + offset * DAY).toISOString().slice(0, 10);
export const weekdayAt = (now: Date, offset: number) => new Date(ist(now).getTime() + offset * DAY).getUTCDay();
export const offsetOfWeekday = (now: Date, weekday: number) => (weekday - ist(now).getUTCDay() + 7) % 7;
export const isBookable = (now: Date, offset: number) => offset >= 0 && offset <= 3 && weekdayAt(now, offset) !== 0;
export const slotPassed = (now: Date, slot: string) => ist(now).getUTCHours() >= ({ morning: 11, afternoon: 15, evening: 18 }[slot] ?? 24);

export function nextBookable(now: Date, from: number): number | null {
  for (let i = Math.max(0, from); i <= 3; i++) if (isBookable(now, i)) return i;
  return null;
}
