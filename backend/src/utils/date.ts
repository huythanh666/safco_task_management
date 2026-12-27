import { TaskStatus } from '@prisma/client';

const VN_OFFSET_MS = 7 * 60 * 60 * 1000; // Asia/Ho_Chi_Minh = UTC+7 (no DST)

export interface WorkShift {
  start: string; // "HH:mm"
  end: string;   // "HH:mm"
}

export interface WorkHoursConfig {
  timezone: string;
  workingDays: number[]; // 0=Sun .. 6=Sat
  shifts: WorkShift[];
}

export const DEFAULT_WORK_HOURS: WorkHoursConfig = {
  timezone: 'Asia/Ho_Chi_Minh',
  workingDays: [1, 2, 3, 4, 5, 6],
  shifts: [
    { start: '08:00', end: '12:00' },
    { start: '13:00', end: '17:00' },
  ],
};

export function isTaskTerminal(status: TaskStatus): boolean {
  return status === TaskStatus.COMPLETED || status === TaskStatus.CANCELLED;
}

export function computeIsOverdue(currentDeadline: Date, status: TaskStatus, now: Date = new Date()): boolean {
  if (isTaskTerminal(status)) return false;
  return now.getTime() > currentDeadline.getTime();
}

export type DeadlineState = 'COMPLETED' | 'CANCELLED' | 'OVERDUE' | 'DUE_24H' | 'DUE_3D' | 'ON_TRACK';

export function computeDeadlineState(
  currentDeadline: Date,
  status: TaskStatus,
  now: Date = new Date()
): DeadlineState {
  if (status === TaskStatus.COMPLETED) return 'COMPLETED';
  if (status === TaskStatus.CANCELLED) return 'CANCELLED';

  const diffMs = currentDeadline.getTime() - now.getTime();
  if (diffMs < 0) return 'OVERDUE';
  if (diffMs <= 24 * 60 * 60 * 1000) return 'DUE_24H';
  if (diffMs <= 3 * 24 * 60 * 60 * 1000) return 'DUE_3D';
  return 'ON_TRACK';
}

export function computeIsAtRisk(
  startDate: Date,
  currentDeadline: Date,
  progressPercent: number,
  status: TaskStatus,
  now: Date = new Date()
): boolean {
  if (isTaskTerminal(status) || status === TaskStatus.SUBMITTED) return false;
  if (now.getTime() > currentDeadline.getTime()) return true;

  const totalDuration = currentDeadline.getTime() - startDate.getTime();
  if (totalDuration <= 0) return progressPercent < 100;

  const elapsed = Math.max(0, now.getTime() - startDate.getTime());
  const elapsedRatio = elapsed / totalDuration;
  const remainingMs = currentDeadline.getTime() - now.getTime();

  // At risk if >= 70% of time elapsed while progress < 50%, OR < 24h left with progress < 70%
  if (elapsedRatio >= 0.7 && progressPercent < 50) return true;
  if (remainingMs <= 24 * 60 * 60 * 1000 && progressPercent < 70) return true;
  return false;
}

export function getVnDayBoundsUtc(referenceUtc: Date = new Date()): { startUtc: Date; endUtc: Date } {
  const vnTime = new Date(referenceUtc.getTime() + VN_OFFSET_MS);
  const year = vnTime.getUTCFullYear();
  const month = vnTime.getUTCMonth();
  const day = vnTime.getUTCDate();

  const startUtc = new Date(Date.UTC(year, month, day, 0, 0, 0, 0) - VN_OFFSET_MS);
  const endUtc = new Date(Date.UTC(year, month, day, 23, 59, 59, 999) - VN_OFFSET_MS);
  return { startUtc, endUtc };
}

export function formatVnDateTime(utcDate: Date): string {
  const vn = new Date(utcDate.getTime() + VN_OFFSET_MS);
  const dd = String(vn.getUTCDate()).padStart(2, '0');
  const mm = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = vn.getUTCFullYear();
  const hh = String(vn.getUTCHours()).padStart(2, '0');
  const mi = String(vn.getUTCMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} - ${hh}:${mi}`;
}

function parseMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function toVnDateKey(vnDate: Date): string {
  const yyyy = vnDate.getUTCFullYear();
  const mm = String(vnDate.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(vnDate.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Adds N business working hours starting from startUtc, respecting Asia/Ho_Chi_Minh
 * working days, shifts, and holiday dates (YYYY-MM-DD strings).
 */
export function addWorkingHours(
  startUtc: Date,
  hoursToAdd: number,
  config: WorkHoursConfig = DEFAULT_WORK_HOURS,
  holidayKeys: Set<string> = new Set()
): Date {
  if (hoursToAdd <= 0) return new Date(startUtc.getTime());

  let remainingMinutes = Math.round(hoursToAdd * 60);
  const shifts = config.shifts
    .map((s) => ({ start: parseMinutes(s.start), end: parseMinutes(s.end) }))
    .sort((a, b) => a.start - b.start);

  // Work in shifted VN clock using UTC accessors
  let cursor = new Date(startUtc.getTime() + VN_OFFSET_MS);
  let safetyDays = 0;

  while (remainingMinutes > 0 && safetyDays < 366) {
    const dayOfWeek = cursor.getUTCDay();
    const dateKey = toVnDateKey(cursor);
    const isWorkingDay = config.workingDays.includes(dayOfWeek) && !holidayKeys.has(dateKey);

    if (isWorkingDay) {
      const currentMinuteOfDay = cursor.getUTCHours() * 60 + cursor.getUTCMinutes();
      for (const shift of shifts) {
        if (currentMinuteOfDay >= shift.end) continue;

        const effectiveStart = Math.max(currentMinuteOfDay, shift.start);
        const availableInShift = shift.end - effectiveStart;

        if (remainingMinutes <= availableInShift) {
          const targetMinute = effectiveStart + remainingMinutes;
          cursor.setUTCHours(Math.floor(targetMinute / 60), targetMinute % 60, 0, 0);
          return new Date(cursor.getTime() - VN_OFFSET_MS);
        }

        remainingMinutes -= availableInShift;
        cursor.setUTCHours(Math.floor(shift.end / 60), shift.end % 60, 0, 0);
      }
    }

    // Advance to next day 00:00 VN
    cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth(), cursor.getUTCDate() + 1, 0, 0, 0, 0));
    safetyDays += 1;
  }

  return new Date(cursor.getTime() - VN_OFFSET_MS);
}
