let tz = 'Asia/Kolkata';
export function setTimezone(t: string) {
  tz = t;
}
/** Outlet-local calendar date YYYY-MM-DD. */
export function localDate(d: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  return parts; // en-CA yields YYYY-MM-DD
}
/** Outlet-local HH:MM. */
export function localTime(d: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}
export function localHour(iso: string): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', hour12: false }).format(new Date(iso)));
}
export function nowIso(): string {
  return new Date().toISOString();
}
/** Financial year label (Apr–Mar) for an outlet-local date string. */
export function fyOf(dateStr: string): string {
  const [y, m] = dateStr.split('-').map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${String(start).slice(2)}${String(start + 1).slice(2)}`;
}
export function isDateStr(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s);
}
/** SQLite date() modifier that converts stored UTC timestamps to outlet-local time, e.g. "+330 minutes" for IST. */
export function sqlTzModifier(at: Date = new Date()): string {
  const local = new Date(at.toLocaleString('en-US', { timeZone: tz }));
  const utc = new Date(at.toLocaleString('en-US', { timeZone: 'UTC' }));
  const mins = Math.round((local.getTime() - utc.getTime()) / 60000);
  return `${mins >= 0 ? '+' : ''}${mins} minutes`;
}
