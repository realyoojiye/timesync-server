import { getSupabaseAdmin } from '../config/supabase';
import type { RoomDetailDto, RoomDto, RoomMemberDto, RoomSummaryDto } from '../types/api';
import { badRequest, conflict, forbidden, notFound } from '../utils/httpError';
import { unwrap } from '../utils/supabaseError';
import { listConfirmations } from './confirmation.service';
import { MEMBER_COLUMNS, type MemberRow, ROOM_COLUMNS, type RoomRow, toMemberDto, toRoomDto } from './mappers';

export interface CreateRoomInput {
  title: string;
  targetMonth: string;
  /** null = 인원 제한 없음 */
  maxMembers: number | null;
}

/** 방 생성 + 방장 자동 참여 (create_timesync_room RPC, 하나의 트랜잭션) */
export async function createRoom(ownerId: string, input: CreateRoomInput): Promise<RoomSummaryDto> {
  const row = unwrap<RoomRow & { created_at: string }>(
    await getSupabaseAdmin().rpc('create_timesync_room', {
      p_owner_id: ownerId,
      p_title: input.title,
      p_target_month: input.targetMonth,
      p_max_members: input.maxMembers,
    }),
    'Failed to create room',
  );
  return { ...toRoomDto(row), memberCount: 1, joinedAt: row.created_at };
}

/** 내가 참여한 방 목록 (최근 참여 순) */
export async function listMyRooms(userId: string): Promise<RoomSummaryDto[]> {
  const supabase = getSupabaseAdmin();

  const memberships = unwrap<Array<{ joined_at: string; room: RoomRow | null }>>(
    await supabase
      .from('room_members')
      .select(`joined_at, room:rooms(${ROOM_COLUMNS})`)
      .eq('user_id', userId)
      .order('joined_at', { ascending: false }),
    'Failed to load rooms',
  );

  const rooms = memberships.filter((m): m is { joined_at: string; room: RoomRow } => m.room !== null);
  if (rooms.length === 0) return [];

  const memberRows = unwrap<Array<{ room_id: string }>>(
    await supabase
      .from('room_members')
      .select('room_id')
      .in(
        'room_id',
        rooms.map((m) => m.room.id),
      ),
    'Failed to count room members',
  );

  const counts = new Map<string, number>();
  for (const { room_id } of memberRows) counts.set(room_id, (counts.get(room_id) ?? 0) + 1);

  return rooms.map(({ joined_at, room }) => ({
    ...toRoomDto(room),
    memberCount: counts.get(room.id) ?? 0,
    joinedAt: joined_at,
  }));
}

export async function findRoom(roomId: string): Promise<RoomDto | null> {
  const row = unwrap<RoomRow | null>(
    await getSupabaseAdmin().from('rooms').select(ROOM_COLUMNS).eq('id', roomId).maybeSingle(),
    'Failed to load room',
  );
  return row ? toRoomDto(row) : null;
}

export async function listMembers(roomId: string): Promise<RoomMemberDto[]> {
  const rows = unwrap<MemberRow[]>(
    await getSupabaseAdmin()
      .from('room_members')
      .select(MEMBER_COLUMNS)
      .eq('room_id', roomId)
      .order('joined_at', { ascending: true }),
    'Failed to load room members',
  );
  return rows.map(toMemberDto);
}

export async function getRoomDetail(roomId: string): Promise<RoomDetailDto> {
  const room = await findRoom(roomId);
  if (!room) throw notFound('Room not found');
  const [members, confirmations] = [await listMembers(roomId), await listConfirmations(roomId)];
  return { ...room, members, confirmations };
}

/**
 * 초대 코드로 입장 (join_timesync_room RPC).
 * 정원 확인과 입장이 한 트랜잭션이라 동시에 들어와도 maxMembers 를 넘지 않는다.
 * 이미 멤버면 그대로 성공.
 */
export async function joinRoom(userId: string, inviteCode: string): Promise<RoomDetailDto> {
  const rows = unwrap<Array<{ room_id: string | null; status: string }>>(
    await getSupabaseAdmin().rpc('join_timesync_room', { p_invite_code: inviteCode, p_user_id: userId }),
    'Failed to join room',
  );
  const result = rows[0];
  if (!result || result.status === 'not_found' || !result.room_id) throw notFound('Invalid invite code');
  if (result.status === 'full') throw conflict('This room is full', 'ROOM_FULL');
  return getRoomDetail(result.room_id);
}

/** 방장 확인 (requireRoomOwner 미들웨어에서 사용) */
export async function getRoomOwnerId(roomId: string): Promise<string | null> {
  const row = unwrap<{ owner_id: string } | null>(
    await getSupabaseAdmin().from('rooms').select('owner_id').eq('id', roomId).maybeSingle(),
    'Failed to load room',
  );
  return row?.owner_id ?? null;
}

async function countMembers(roomId: string): Promise<number> {
  const rows = unwrap<Array<{ user_id: string }>>(
    await getSupabaseAdmin().from('room_members').select('user_id').eq('room_id', roomId),
    'Failed to count room members',
  );
  return rows.length;
}

export interface UpdateRoomInput {
  title?: string;
  targetMonth?: string;
  /** undefined = 그대로, null = 제한 없음 */
  maxMembers?: number | null;
}

/** 방장: 방 이름 / 대상 월 / 최대 인원 변경 */
export async function updateRoom(roomId: string, input: UpdateRoomInput): Promise<RoomDetailDto> {
  const patch: Record<string, unknown> = {};
  if (input.title !== undefined) patch.title = input.title;
  if (input.targetMonth !== undefined) patch.target_month = input.targetMonth;
  if (input.maxMembers !== undefined) {
    if (input.maxMembers !== null) {
      const count = await countMembers(roomId);
      if (input.maxMembers < count) {
        throw badRequest(`maxMembers cannot be less than the current member count (${count})`, {
          field: 'maxMembers',
          memberCount: count,
        });
      }
    }
    patch.max_members = input.maxMembers;
  }
  if (Object.keys(patch).length === 0) throw badRequest('Nothing to update');

  unwrap(await getSupabaseAdmin().from('rooms').update(patch).eq('id', roomId), 'Failed to update room');
  return getRoomDetail(roomId);
}

/** 방장: 초대 코드 다시 만들기 → 예전 코드·링크는 더 이상 쓸 수 없다 */
export async function regenerateInviteCode(roomId: string): Promise<RoomDetailDto> {
  unwrap(
    await getSupabaseAdmin().rpc('regenerate_timesync_invite_code', { p_room_id: roomId }),
    'Failed to regenerate invite code',
  );
  return getRoomDetail(roomId);
}

/** 방장: 방 삭제 (멤버·일정·코멘트·확정은 FK cascade 로 함께 삭제) */
export async function deleteRoom(roomId: string): Promise<void> {
  unwrap(await getSupabaseAdmin().from('rooms').delete().eq('id', roomId), 'Failed to delete room');
}

/** 이 방에서 쓸 내 이름. null = 기본 이름(profiles.name)으로 되돌리기 */
export async function setMyNickname(roomId: string, userId: string, nickname: string | null): Promise<RoomMemberDto> {
  const row = unwrap<MemberRow | null>(
    await getSupabaseAdmin()
      .from('room_members')
      .update({ nickname })
      .eq('room_id', roomId)
      .eq('user_id', userId)
      .select(MEMBER_COLUMNS)
      .maybeSingle(),
    'Failed to update nickname',
  );
  if (!row) throw notFound('Member not found');
  return toMemberDto(row);
}

/**
 * 멤버 내보내기 / 방 나가기.
 * - 본인: 방장이 아니면 나갈 수 있다 (방장은 방을 삭제해야 한다)
 * - 다른 사람: 방장만 내보낼 수 있다
 * 그 방의 일정·템플릿·코멘트는 FK cascade 로 함께 지워진다.
 */
export async function removeMember(roomId: string, actorId: string, targetId: string): Promise<void> {
  const ownerId = await getRoomOwnerId(roomId);
  if (!ownerId) throw notFound('Room not found');

  if (targetId === actorId) {
    if (actorId === ownerId) throw badRequest('The room owner cannot leave. Delete the room instead.');
  } else if (actorId !== ownerId) {
    throw forbidden('Only the room owner can remove members');
  } else if (targetId === ownerId) {
    throw badRequest('The room owner cannot be removed');
  }

  const removed = unwrap<Array<{ user_id: string }>>(
    await getSupabaseAdmin()
      .from('room_members')
      .delete()
      .eq('room_id', roomId)
      .eq('user_id', targetId)
      .select('user_id'),
    'Failed to remove member',
  );
  if (removed.length === 0) throw notFound('Member not found');
}
