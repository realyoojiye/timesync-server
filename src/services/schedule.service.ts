import { getSupabaseAdmin } from '../config/supabase';
import type {
  ApplyWeeklyTemplateResultDto,
  DailyScheduleDto,
  MonthScheduleDto,
  WeeklyTemplateDto,
} from '../types/api';
import type { WeeklyTemplateInput } from '../utils/input';
import { monthRange, summarizeMonth } from '../utils/schedule';
import { unwrap } from '../utils/supabaseError';
import { DAILY_COLUMNS, type DailyScheduleRow, toDailyScheduleDto } from './mappers';
import { listMembers } from './room.service';

/** 한 달치 전체 멤버 일정 + 날짜별 공통 가능 시간 */
export async function getMonthSchedules(roomId: string, month: string): Promise<MonthScheduleDto> {
  const { start, end } = monthRange(month);

  const [members, rows] = await Promise.all([
    listMembers(roomId),
    getSupabaseAdmin()
      .from('daily_schedules')
      .select(DAILY_COLUMNS)
      .eq('room_id', roomId)
      .gte('schedule_date', start)
      .lte('schedule_date', end)
      .order('schedule_date', { ascending: true })
      .then((result) => unwrap<DailyScheduleRow[]>(result, 'Failed to load schedules')),
  ]);

  const schedules = rows.map(toDailyScheduleDto);
  return {
    month,
    members,
    schedules,
    days: summarizeMonth(
      month,
      members.map((m) => m.id),
      schedules,
    ),
  };
}

/** 내 주간 템플릿. 저장되지 않은 요일은 빈 배열(종일 가능)로 채워 항상 7개를 돌려준다. */
export async function getMyWeeklyTemplate(roomId: string, userId: string): Promise<WeeklyTemplateDto> {
  const rows = unwrap<Array<{ day_of_week: number; unavailable_hours: number[] }>>(
    await getSupabaseAdmin()
      .from('weekly_templates')
      .select('day_of_week, unavailable_hours')
      .eq('room_id', roomId)
      .eq('user_id', userId),
    'Failed to load weekly template',
  );

  const byDay = new Map(rows.map((row) => [row.day_of_week, row.unavailable_hours]));
  return {
    templates: Array.from({ length: 7 }, (_, dayOfWeek) => ({
      dayOfWeek,
      unavailableHours: [...(byDay.get(dayOfWeek) ?? [])].sort((a, b) => a - b),
    })),
  };
}

export interface ApplyWeeklyTemplateInput {
  templates: WeeklyTemplateInput[];
  month?: string;
  forceOverwrite: boolean;
}

/** 템플릿 저장 + 대상 월 일괄 적용. 수동 수정한 날짜는 forceOverwrite 일 때만 덮어쓴다. */
export async function applyMyWeeklyTemplate(
  roomId: string,
  userId: string,
  input: ApplyWeeklyTemplateInput,
): Promise<ApplyWeeklyTemplateResultDto> {
  const result = unwrap<{
    target_month: string;
    template_count: number;
    applied_count: number;
    protected_count: number;
  }>(
    await getSupabaseAdmin().rpc('apply_timesync_weekly_template', {
      p_room_id: roomId,
      p_user_id: userId,
      p_templates: input.templates.map((t) => ({ day_of_week: t.dayOfWeek, unavailable_hours: t.unavailableHours })),
      p_force_overwrite: input.forceOverwrite,
      p_target_month: input.month ?? null,
    }),
    'Failed to apply weekly template',
  );

  return {
    targetMonth: result.target_month,
    templateCount: result.template_count,
    appliedCount: result.applied_count,
    protectedCount: result.protected_count,
  };
}

/** 특정 날짜의 내 일정 수정 → is_overridden = true */
export async function upsertMyDailySchedule(
  roomId: string,
  userId: string,
  date: string,
  unavailableHours: number[],
): Promise<DailyScheduleDto> {
  const row = unwrap<DailyScheduleRow>(
    await getSupabaseAdmin().rpc('upsert_timesync_daily_schedule', {
      p_room_id: roomId,
      p_user_id: userId,
      p_schedule_date: date,
      p_unavailable_hours: unavailableHours,
    }),
    'Failed to save schedule',
  );
  return toDailyScheduleDto(row);
}
