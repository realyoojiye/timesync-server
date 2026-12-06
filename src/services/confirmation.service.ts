import { getSupabaseAdmin } from '../config/supabase';
import type { ConfirmationDto } from '../types/api';
import { notFound } from '../utils/httpError';
import { unwrap } from '../utils/supabaseError';
import { CONFIRMATION_COLUMNS, type ConfirmationRow, toConfirmationDto } from './mappers';

/** 방의 확정 일정 (날짜·시작 시각 순) — 멤버 모두 볼 수 있다 */
export async function listConfirmations(roomId: string): Promise<ConfirmationDto[]> {
  const rows = unwrap<ConfirmationRow[]>(
    await getSupabaseAdmin()
      .from('room_confirmations')
      .select(CONFIRMATION_COLUMNS)
      .eq('room_id', roomId)
      .order('confirm_date', { ascending: true })
      .order('start_hour', { ascending: true }),
    'Failed to load confirmations',
  );
  return rows.map(toConfirmationDto);
}

export interface ConfirmationInput {
  date: string;
  startHour: number;
  endHour: number;
  note: string | null;
}

/** 방장: 일정 확정. 같은 날짜·시작 시각이 이미 있으면 409 */
export async function createConfirmation(
  roomId: string,
  ownerId: string,
  input: ConfirmationInput,
): Promise<ConfirmationDto> {
  const row = unwrap<ConfirmationRow>(
    await getSupabaseAdmin()
      .from('room_confirmations')
      .insert({
        room_id: roomId,
        confirm_date: input.date,
        start_hour: input.startHour,
        end_hour: input.endHour,
        note: input.note,
        created_by: ownerId,
      })
      .select(CONFIRMATION_COLUMNS)
      .single(),
    'Failed to confirm schedule',
  );
  return toConfirmationDto(row);
}

/** 방장: 확정 취소 */
export async function deleteConfirmation(roomId: string, confirmationId: string): Promise<void> {
  const removed = unwrap<Array<{ id: string }>>(
    await getSupabaseAdmin()
      .from('room_confirmations')
      .delete()
      .eq('id', confirmationId)
      .eq('room_id', roomId)
      .select('id'),
    'Failed to delete confirmation',
  );
  if (removed.length === 0) throw notFound('Confirmation not found');
}
