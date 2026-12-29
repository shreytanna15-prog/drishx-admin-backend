const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Calendar date stored at noon UTC so it stays on the same day in IST and UTC. */
export function parseBillDate(value: string): Date | null {
  const m = DATE_RE.exec(value);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d, 12));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return date;
}

export function toBillDateString(date: Date): string {
  // Shift to IST before taking the calendar day.
  return new Date(date.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

export function addBillDays(value: string, days: number): string {
  const date = parseBillDate(value);
  if (!date) return value;
  return new Date(date.getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatBillDate(value: string | null | undefined): string {
  const date = value ? parseBillDate(value) : null;
  if (!date) return "—";
  return `${String(date.getUTCDate()).padStart(2, "0")} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

export function billDaysBetween(from: string, to: string): number {
  const a = parseBillDate(from);
  const b = parseBillDate(to);
  if (!a || !b) return 0;
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}
