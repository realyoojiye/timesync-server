import { datesInMonth, monthRange, summarizeMonth } from '../src/utils/schedule';

describe('schedule utils', () => {
  it('monthRange 는 윤년과 월말을 정확히 계산한다', () => {
    expect(monthRange('2026-10')).toEqual({ start: '2026-10-01', end: '2026-10-31' });
    expect(monthRange('2026-02')).toEqual({ start: '2026-02-01', end: '2026-02-28' });
    expect(monthRange('2028-02')).toEqual({ start: '2028-02-01', end: '2028-02-29' });
    expect(datesInMonth('2026-11')).toHaveLength(30);
  });

  it('summarizeMonth 는 멤버 불가능 시간을 합쳐 공통 가능 시간을 구한다', () => {
    const days = summarizeMonth(
      '2026-10',
      ['a', 'b'],
      [
        { userId: 'a', date: '2026-10-01', unavailableHours: [0, 1, 2] },
        { userId: 'b', date: '2026-10-01', unavailableHours: [2, 3] },
        { userId: 'gone', date: '2026-10-01', unavailableHours: [10] }, // 나간 멤버는 무시
      ],
    );
    expect(days).toHaveLength(31);
    expect(days[0]).toEqual({
      date: '2026-10-01',
      availableHours: Array.from({ length: 20 }, (_, i) => i + 4),
      allUnavailable: false,
      filledMemberCount: 2,
    });
    // 일정이 없는 날은 종일 가능
    expect(days[1]?.availableHours).toHaveLength(24);
    expect(days[1]?.filledMemberCount).toBe(0);
  });

  it('공통 가능 시간이 없으면 allUnavailable = true (회색 원)', () => {
    const all = Array.from({ length: 24 }, (_, i) => i);
    const [first] = summarizeMonth('2026-10', ['a'], [{ userId: 'a', date: '2026-10-01', unavailableHours: all }]);
    expect(first).toMatchObject({ availableHours: [], allUnavailable: true });
  });
});
