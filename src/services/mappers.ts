/** DB(snake_case) 행 → API(camelCase) DTO 변환 */
import type { UserType } from '../types/auth';
import type { CommentDto, ConfirmationDto, DailyScheduleDto, ProfileDto, RoomDto, RoomMemberDto } from '../types/api';

export interface ProfileRow {
  id: string;
  email: string | null;
  name: string;
  avatar: string | null;
  provider: string;
  user_type: UserType;
}

export interface RoomRow {
  id: string;
  invite_code: string;
  title: string;
  target_month: string;
  owner_id: string;
  max_members: number | null;
  created_at: string;
}

export interface MemberRow {
  user_id: string;
  joined_at: string;
  nickname?: string | null;
  profile: { name: string; avatar: string | null } | null;
}

export interface ConfirmationRow {
  id: string;
  confirm_date: string;
  start_hour: number;
  end_hour: number;
  note: string | null;
  created_by: string;
  created_at: string;
}

export interface DailyScheduleRow {
  user_id: string;
  schedule_date: string;
  unavailable_hours: number[];
  is_overridden: boolean;
  updated_at: string;
}

export interface CommentRow {
  id: string;
  room_id: string;
  user_id: string;
  schedule_date: string;
  content: string;
  created_at: string;
  updated_at: string;
}

export const ROOM_COLUMNS = 'id, invite_code, title, target_month, owner_id, max_members, created_at';
export const DAILY_COLUMNS = 'user_id, schedule_date, unavailable_hours, is_overridden, updated_at';
export const COMMENT_COLUMNS = 'id, room_id, user_id, schedule_date, content, created_at, updated_at';
export const MEMBER_COLUMNS = 'user_id, joined_at, nickname, profile:profiles(name, avatar)';
export const CONFIRMATION_COLUMNS = 'id, confirm_date, start_hour, end_hour, note, created_by, created_at';

export function toProfileDto(row: ProfileRow): ProfileDto {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    avatar: row.avatar,
    provider: row.provider,
    userType: row.user_type,
  };
}

export function toRoomDto(row: RoomRow): RoomDto {
  return {
    id: row.id,
    inviteCode: row.invite_code,
    title: row.title,
    targetMonth: row.target_month,
    ownerId: row.owner_id,
    maxMembers: row.max_members ?? null,
    createdAt: row.created_at,
  };
}

export function toMemberDto(row: MemberRow): RoomMemberDto {
  const profileName = row.profile?.name ?? '';
  const nickname = row.nickname ?? null;
  return {
    id: row.user_id,
    name: nickname ?? profileName,
    nickname,
    profileName,
    avatar: row.profile?.avatar ?? null,
    joinedAt: row.joined_at,
  };
}

export function toConfirmationDto(row: ConfirmationRow): ConfirmationDto {
  return {
    id: row.id,
    date: row.confirm_date,
    startHour: row.start_hour,
    endHour: row.end_hour,
    note: row.note,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

export function toDailyScheduleDto(row: DailyScheduleRow): DailyScheduleDto {
  return {
    userId: row.user_id,
    date: row.schedule_date,
    unavailableHours: [...row.unavailable_hours].sort((a, b) => a - b),
    isOverridden: row.is_overridden,
    updatedAt: row.updated_at,
  };
}

export function toCommentDto(row: CommentRow, authorName: string): CommentDto {
  return {
    id: row.id,
    roomId: row.room_id,
    userId: row.user_id,
    authorName,
    date: row.schedule_date,
    content: row.content,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
