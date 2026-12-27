import { TaskStatus } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import {
  addWorkingHours,
  computeDeadlineState,
  computeIsAtRisk,
  computeIsOverdue,
  DEFAULT_WORK_HOURS,
} from '../src/utils/date';

describe('Date & Deadline business utilities', () => {
  it('computes overdue dynamically and never marks COMPLETED/CANCELLED as overdue', () => {
    const pastDeadline = new Date('2026-12-01T10:00:00.000Z');
    const now = new Date('2026-12-05T10:00:00.000Z');

    expect(computeIsOverdue(pastDeadline, TaskStatus.IN_PROGRESS, now)).toBe(true);
    expect(computeIsOverdue(pastDeadline, TaskStatus.PENDING_ACCEPTANCE, now)).toBe(true);
    expect(computeIsOverdue(pastDeadline, TaskStatus.COMPLETED, now)).toBe(false);
    expect(computeIsOverdue(pastDeadline, TaskStatus.CANCELLED, now)).toBe(false);
    expect(computeDeadlineState(pastDeadline, TaskStatus.IN_PROGRESS, now)).toBe('OVERDUE');
    expect(computeDeadlineState(pastDeadline, TaskStatus.COMPLETED, now)).toBe('COMPLETED');
  });

  it('adds 2 working hours skipping lunch break (12:00-13:00 Asia/Ho_Chi_Minh)', () => {
    // 11:00 VN = 04:00 UTC (Monday 2026-12-28)
    const startUtc = new Date('2026-12-28T04:00:00.000Z');
    const result = addWorkingHours(startUtc, 2, DEFAULT_WORK_HOURS);
    // 11:00-12:00 (1h) + skip 12:00-13:00 + 13:00-14:00 (1h) => 14:00 VN = 07:00 UTC
    expect(result.toISOString()).toBe('2026-12-28T07:00:00.000Z');
  });

  it('adds 2 working hours across Saturday evening, skipping Sunday and a Monday holiday', () => {
    // Saturday 2026-12-26 16:00 VN = 09:00 UTC
    const startUtc = new Date('2026-12-26T09:00:00.000Z');
    const holidays = new Set(['2026-12-28']); // Monday is a holiday
    const result = addWorkingHours(startUtc, 2, DEFAULT_WORK_HOURS, holidays);
    // Sat 16:00-17:00 (1h) -> skip Sun Dec 27 -> skip Holiday Mon Dec 28 -> Tue Dec 29 08:00-09:00 (1h)
    // Tue 2026-12-29 09:00 VN = 02:00 UTC
    expect(result.toISOString()).toBe('2026-12-29T02:00:00.000Z');
  });

  it('flags tasks as at-risk when >=70% time elapsed with <50% progress', () => {
    const start = new Date('2026-12-01T00:00:00.000Z');
    const deadline = new Date('2026-12-11T00:00:00.000Z'); // 10 days
    const now = new Date('2026-12-09T00:00:00.000Z'); // 80% elapsed

    expect(computeIsAtRisk(start, deadline, 30, TaskStatus.IN_PROGRESS, now)).toBe(true);
    expect(computeIsAtRisk(start, deadline, 80, TaskStatus.IN_PROGRESS, now)).toBe(false);
    expect(computeIsAtRisk(start, deadline, 30, TaskStatus.COMPLETED, now)).toBe(false);
  });
});
