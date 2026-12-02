const IST_TIMEZONE = 'Asia/Kolkata';

export function getTodayIST(referenceDate: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(referenceDate);

  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function getISTDateString(isoTimestamp: string): string {
  return getTodayIST(new Date(isoTimestamp));
}

export function addDaysIST(dateStr: string, offsetDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + offsetDays, 12, 0, 0));
  return utc.toISOString().slice(0, 10);
}

export function buildISTTimestamp(dateStr: string, hour: number, minute = 0): string {
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  return `${dateStr}T${hh}:${mm}:00+05:30`;
}

export function getShiftBounds(
  dateStr: string,
  startHour: number,
  startMinute: number,
  endHour: number,
  endMinute: number
): { startTime: string; endTime: string } {
  const startTime = buildISTTimestamp(dateStr, startHour, startMinute);
  const endDate =
    endHour < startHour || (endHour === startHour && endMinute <= startMinute)
      ? addDaysIST(dateStr, 1)
      : dateStr;
  const endTime = buildISTTimestamp(endDate, endHour, endMinute);
  return { startTime, endTime };
}

export function getDayOfWeekIST(dateStr: string): number {
  // 0 = Sun, 1 = Mon ... 6 = Sat
  const d = new Date(`${dateStr}T12:00:00+05:30`);
  return d.getUTCDay();
}

export function getWeekStartMondayIST(dateStr: string): string {
  const dow = getDayOfWeekIST(dateStr); // 0..6
  const diffToMonday = dow === 0 ? -6 : 1 - dow;
  return addDaysIST(dateStr, diffToMonday);
}

export function formatISTDate(dateOrIso: string): string {
  if (!dateOrIso) return '—';
  const dateObj = dateOrIso.includes('T')
    ? new Date(dateOrIso)
    : new Date(`${dateOrIso}T12:00:00+05:30`);
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(dateObj);
}

export function formatISTTime(iso: string | null): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(iso));
}

export function formatISTTimeWithSeconds(iso: string | null): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(iso));
}

export function formatISTDateTime(iso: string | null): string {
  if (!iso) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: IST_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(iso));
}

export function getDurationHours(startIso: string, endIso: string): number {
  const startMs = new Date(startIso).getTime();
  const endMs = new Date(endIso).getTime();
  return Math.max(0, (endMs - startMs) / (1000 * 60 * 60));
}

export function rangesOverlap(
  aStartIso: string,
  aEndIso: string,
  bStartIso: string,
  bEndIso: string
): boolean {
  const aStart = new Date(aStartIso).getTime();
  const aEnd = new Date(aEndIso).getTime();
  const bStart = new Date(bStartIso).getTime();
  const bEnd = new Date(bEndIso).getTime();
  return aStart < bEnd && bStart < aEnd;
}

export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000; // metres
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

export function enumerateDates(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  let cursor = startDate;
  let guard = 0;
  while (cursor <= endDate && guard < 120) {
    dates.push(cursor);
    cursor = addDaysIST(cursor, 1);
    guard += 1;
  }
  return dates;
}
