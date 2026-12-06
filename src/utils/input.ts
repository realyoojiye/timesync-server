import { badRequest } from './httpError';

export const MIN_HOUR = 0;
export const MAX_HOUR = 23;
export const MIN_DAY_OF_WEEK = 0; // 월
export const MAX_DAY_OF_WEEK = 6; // 일

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;
const INVITE_CODE_PATTERN = /^[A-HJKMNP-Z2-9]{8}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface WeeklyTemplateInput {
  dayOfWeek: number;
  unavailableHours: number[];
}

/** YYYY-MM-DD 형식이면서 실제로 존재하는 날짜인지 확인한다 (예: 2026-02-30 거부). */
export function isValidDateString(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));

  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** YYYY-MM 형식(대상 월)인지 확인한다. */
export function isValidMonthString(value: unknown): value is string {
  return typeof value === 'string' && MONTH_PATTERN.test(value);
}

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

export function isValidHour(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= MIN_HOUR && value <= MAX_HOUR;
}

export function parseDate(value: unknown, field = 'date'): string {
  if (!isValidDateString(value)) {
    throw badRequest(`${field} must be a valid date in YYYY-MM-DD format`, { field });
  }
  return value;
}

export function parseMonth(value: unknown, field = 'targetMonth'): string {
  if (!isValidMonthString(value)) {
    throw badRequest(`${field} must be in YYYY-MM format`, { field });
  }
  return value;
}

export function parseUuid(value: unknown, field = 'id'): string {
  if (!isValidUuid(value)) {
    throw badRequest(`${field} must be a valid UUID`, { field });
  }
  return value.toLowerCase();
}

/**
 * 불가능 시각 배열을 검증한다. 0~23 정수만 허용하고, 중복 제거 후 오름차순으로 돌려준다.
 */
export function parseHours(value: unknown, field = 'unavailableHours'): number[] {
  if (!Array.isArray(value)) {
    throw badRequest(`${field} must be an array of integers between ${MIN_HOUR} and ${MAX_HOUR}`, { field });
  }

  const invalid = value.filter((hour) => !isValidHour(hour));
  if (invalid.length > 0) {
    throw badRequest(`${field} must contain only integers between ${MIN_HOUR} and ${MAX_HOUR}`, {
      field,
      invalid,
    });
  }

  return [...new Set(value as number[])].sort((a, b) => a - b);
}

export function parseDayOfWeek(value: unknown, field = 'dayOfWeek'): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < MIN_DAY_OF_WEEK || value > MAX_DAY_OF_WEEK) {
    throw badRequest(`${field} must be an integer between ${MIN_DAY_OF_WEEK} (Mon) and ${MAX_DAY_OF_WEEK} (Sun)`, {
      field,
    });
  }
  return value;
}

/** 주간 템플릿 배열 검증: 1~7개, 요일 중복 금지. */
export function parseWeeklyTemplates(value: unknown, field = 'templates'): WeeklyTemplateInput[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 7) {
    throw badRequest(`${field} must be an array of 1 to 7 day templates`, { field });
  }

  const seen = new Set<number>();
  return value.map((item, index) => {
    if (typeof item !== 'object' || item === null) {
      throw badRequest(`${field}[${index}] must be an object`, { field });
    }
    const record = item as Record<string, unknown>;
    const dayOfWeek = parseDayOfWeek(record.dayOfWeek, `${field}[${index}].dayOfWeek`);
    if (seen.has(dayOfWeek)) {
      throw badRequest(`${field} contains duplicate dayOfWeek ${dayOfWeek}`, { field });
    }
    seen.add(dayOfWeek);

    return {
      dayOfWeek,
      unavailableHours: parseHours(record.unavailableHours, `${field}[${index}].unavailableHours`),
    };
  });
}

export function parseNonEmptyString(value: unknown, field: string, maxLength: number): string {
  if (typeof value !== 'string') {
    throw badRequest(`${field} must be a string`, { field });
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) {
    throw badRequest(`${field} must be between 1 and ${maxLength} characters`, { field });
  }
  return trimmed;
}

export function parseBoolean(value: unknown, field: string, defaultValue = false): boolean {
  if (value === undefined) return defaultValue;
  if (typeof value !== 'boolean') {
    throw badRequest(`${field} must be a boolean`, { field });
  }
  return value;
}

/** 초대 코드: 공백·하이픈 제거 후 대문자 8자리 (헷갈리는 0 O 1 I L 제외) */
export function parseInviteCode(value: unknown, field = 'inviteCode'): string {
  const code = typeof value === 'string' ? value.replace(/[\s-]/g, '').toUpperCase() : '';
  if (!INVITE_CODE_PATTERN.test(code)) {
    throw badRequest(`${field} must be an 8-character invite code`, { field });
  }
  return code;
}

/** 최대 인원: null(또는 생략) = 제한 없음, 숫자는 2~100 정수 */
export function parseMaxMembers(value: unknown, field = 'maxMembers'): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 2 || value > 100) {
    throw badRequest(`${field} must be null or an integer between 2 and 100`, { field });
  }
  return value;
}

/** 방별 닉네임: null 또는 빈 문자열 = 기본 이름으로 되돌리기, 그 외 1~30자 */
export function parseNickname(value: unknown, field = 'nickname'): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') throw badRequest(`${field} must be a string or null`, { field });
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  if (trimmed.length > 30) throw badRequest(`${field} must be at most 30 characters`, { field });
  return trimmed;
}

/** 확정 구간: 0 <= startHour < endHour <= 24 */
export function parseHourRange(start: unknown, end: unknown): { startHour: number; endHour: number } {
  const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
  if (!isInt(start) || start < 0 || start > 23) throw badRequest('startHour must be an integer between 0 and 23', { field: 'startHour' });
  if (!isInt(end) || end < 1 || end > 24 || end <= start) {
    throw badRequest('endHour must be an integer between startHour + 1 and 24', { field: 'endHour' });
  }
  return { startHour: start, endHour: end };
}
