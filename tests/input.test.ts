import { HttpError } from '../src/utils/httpError';
import {
  isValidDateString,
  parseDate,
  parseHours,
  parseMonth,
  parseWeeklyTemplates,
} from '../src/utils/input';

describe('input validation', () => {
  it('실제로 존재하는 YYYY-MM-DD 날짜만 허용한다', () => {
    expect(isValidDateString('2026-10-23')).toBe(true);
    expect(isValidDateString('2028-02-29')).toBe(true);
    expect(isValidDateString('2026-02-29')).toBe(false);
    expect(isValidDateString('2026-13-01')).toBe(false);
    expect(isValidDateString('2026-1-5')).toBe(false);
    expect(() => parseDate(20261023)).toThrow(HttpError);
  });

  it('대상 월은 YYYY-MM 형식만 허용한다', () => {
    expect(parseMonth('2026-10')).toBe('2026-10');
    expect(() => parseMonth('2026-00')).toThrow(HttpError);
    expect(() => parseMonth('2026/10')).toThrow(HttpError);
  });

  it('시간 배열은 0~23 정수만 허용하고 중복 제거 후 정렬한다', () => {
    expect(parseHours([19, 12, 12, 0, 23])).toEqual([0, 12, 19, 23]);
    expect(parseHours([])).toEqual([]);
    expect(() => parseHours([24])).toThrow(HttpError);
    expect(() => parseHours([-1])).toThrow(HttpError);
    expect(() => parseHours([1.5])).toThrow(HttpError);
    expect(() => parseHours(['3'])).toThrow(HttpError);
    expect(() => parseHours('3')).toThrow(HttpError);
  });

  it('잘못된 시간은 400 과 invalid 목록을 담아 거부한다', () => {
    try {
      parseHours([1, 24, 99]);
      throw new Error('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(HttpError);
      expect((error as HttpError).status).toBe(400);
      expect((error as HttpError).details).toEqual({ field: 'unavailableHours', invalid: [24, 99] });
    }
  });

  it('주간 템플릿은 요일 0~6, 중복 없이 1~7개만 허용한다', () => {
    expect(parseWeeklyTemplates([{ dayOfWeek: 0, unavailableHours: [13, 12] }])).toEqual([
      { dayOfWeek: 0, unavailableHours: [12, 13] },
    ]);
    expect(() => parseWeeklyTemplates([])).toThrow(HttpError);
    expect(() => parseWeeklyTemplates([{ dayOfWeek: 7, unavailableHours: [] }])).toThrow(HttpError);
    expect(() =>
      parseWeeklyTemplates([
        { dayOfWeek: 1, unavailableHours: [] },
        { dayOfWeek: 1, unavailableHours: [2] },
      ]),
    ).toThrow(HttpError);
  });
});
