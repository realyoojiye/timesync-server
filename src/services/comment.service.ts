import { getSupabaseAdmin } from '../config/supabase';
import type { CommentDto } from '../types/api';
import { forbidden, notFound } from '../utils/httpError';
import { unwrap } from '../utils/supabaseError';
import { COMMENT_COLUMNS, type CommentRow, MEMBER_COLUMNS, type MemberRow, toCommentDto, toMemberDto } from './mappers';

/** 코멘트 작성자 이름 = 그 방에서의 이름 (닉네임이 있으면 닉네임, 없으면 기본 이름) */
async function loadAuthorNames(roomId: string, userIds: string[]): Promise<Map<string, string>> {
  if (userIds.length === 0) return new Map();
  const rows = unwrap<MemberRow[]>(
    await getSupabaseAdmin()
      .from('room_members')
      .select(MEMBER_COLUMNS)
      .eq('room_id', roomId)
      .in('user_id', [...new Set(userIds)]),
    'Failed to load comment authors',
  );
  return new Map(rows.map((row) => [row.user_id, toMemberDto(row).name]));
}

async function withAuthor(row: CommentRow): Promise<CommentDto> {
  const names = await loadAuthorNames(row.room_id, [row.user_id]);
  return toCommentDto(row, names.get(row.user_id) ?? '');
}

export async function listComments(roomId: string, date: string): Promise<CommentDto[]> {
  const rows = unwrap<CommentRow[]>(
    await getSupabaseAdmin()
      .from('comments')
      .select(COMMENT_COLUMNS)
      .eq('room_id', roomId)
      .eq('schedule_date', date)
      .order('created_at', { ascending: true }),
    'Failed to load comments',
  );
  const names = await loadAuthorNames(roomId, rows.map((row) => row.user_id));
  return rows.map((row) => toCommentDto(row, names.get(row.user_id) ?? ''));
}

/**
 * 날짜당 한 사람에 코멘트 1개: 없으면 만들고, 있으면 내용을 덮어쓴다.
 * created 는 새로 만들었는지 여부 (insert 시 created_at = updated_at).
 */
export async function upsertMyComment(
  roomId: string,
  userId: string,
  date: string,
  content: string,
): Promise<{ comment: CommentDto; created: boolean }> {
  const row = unwrap<CommentRow>(
    await getSupabaseAdmin()
      .from('comments')
      .upsert(
        { room_id: roomId, user_id: userId, schedule_date: date, content },
        { onConflict: 'room_id,user_id,schedule_date' },
      )
      .select(COMMENT_COLUMNS)
      .single(),
    'Failed to save comment',
  );
  return { comment: await withAuthor(row), created: row.created_at === row.updated_at };
}

async function loadOwnComment(roomId: string, userId: string, commentId: string): Promise<CommentRow> {
  const row = unwrap<CommentRow | null>(
    await getSupabaseAdmin()
      .from('comments')
      .select(COMMENT_COLUMNS)
      .eq('id', commentId)
      .eq('room_id', roomId)
      .maybeSingle(),
    'Failed to load comment',
  );
  if (!row) throw notFound('Comment not found');
  if (row.user_id !== userId) throw forbidden('You can only modify your own comment');
  return row;
}

export async function updateMyComment(
  roomId: string,
  userId: string,
  commentId: string,
  content: string,
): Promise<CommentDto> {
  await loadOwnComment(roomId, userId, commentId);
  const row = unwrap<CommentRow>(
    await getSupabaseAdmin()
      .from('comments')
      .update({ content })
      .eq('id', commentId)
      .eq('user_id', userId)
      .select(COMMENT_COLUMNS)
      .single(),
    'Failed to update comment',
  );
  return withAuthor(row);
}

export async function deleteMyComment(roomId: string, userId: string, commentId: string): Promise<void> {
  await loadOwnComment(roomId, userId, commentId);
  unwrap(
    await getSupabaseAdmin().from('comments').delete().eq('id', commentId).eq('user_id', userId),
    'Failed to delete comment',
  );
}
