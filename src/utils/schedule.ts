import type { DaySummaryDto } from '../types/api';
import { MAX_HOUR, MIN_HOUR } from './input';

export interface ScheduleLike {
  userId: string;
  date: string;
  unavailableHours: number[];
}

const ALL_HOURS = Array.from({ length: MAX_HOUR - MIN_HOUR + 1 }, (_, i) => MIN_HOUR + i);

/** 'YYYY-MM' → 그 달의 첫날·마지막 날 ('YYYY-MM-DD') */
export function monthRange(month: string): { start: string; end: string } {
  const [year, mon] = month.split('-').map(Number) as [number, number];
  const lastDay = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  return { start: `${month}-01`, end: `${month}-${String(lastDay).padStart(2, '0')}` };
}

/** 'YYYY-MM' → 그 달의 모든 날짜 */
export function datesInMonth(month: string): string[] {
  const { end } = monthRange(month);
  const lastDay = Number(end.slice(-2));
  return Array.from({ length: lastDay }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

/**
 * 날짜별 공통 가능 시간 계산.
 * 멤버의 불가능 시각을 합친 뒤 0~23 에서 뺀다. 일정이 저장되지 않은 멤버는 종일 가능으로 본다.
 * memberIds 에 없는 사용자(나간 멤버 등)의 일정은 무시한다.
 */
export function summarizeMonth(month: string, memberIds: string[], schedules: ScheduleLike[]): DaySummaryDto[] {
  const members = new Set(memberIds);
  const byDate = new Map<string, ScheduleLike[]>();
  for (const schedule of schedules) {
    if (!members.has(schedule.userId)) continue;
    const list = byDate.get(schedule.date) ?? [];
    list.push(schedule);
    byDate.set(schedule.date, list);
  }

  return datesInMonth(month).map((date) => {
    const daySchedules = byDate.get(date) ?? [];
    const blocked = new Set<number>();
    for (const schedule of daySchedules) {
      for (const hour of schedule.unavailableHours) blocked.add(hour);
    }
    const availableHours = ALL_HOURS.filter((hour) => !blocked.has(hour));
    return {
      date,
      availableHours,
      allUnavailable: availableHours.length === 0,
      filledMemberCount: daySchedules.length,
    };
  });
}
