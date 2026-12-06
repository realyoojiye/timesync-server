import { getSupabaseAdmin } from '../config/supabase';
import type { AuthUser, UserType } from '../types/auth';
import { asyncHandler } from '../utils/asyncHandler';
import { badRequest, forbidden, internalError, unauthorized } from '../utils/httpError';
import { getRoomOwnerId } from '../services/room.service';
import { isValidUuid } from '../utils/input';

const BEARER_PATTERN = /^Bearer\s+(\S+)$/i;

interface ProfileRow {
  id: string;
  email: string | null;
  name: string;
  user_type: UserType;
  is_active: boolean;
}

/**
 * Authorization: Bearer <Supabase access token> 을 검증하고 req.auth 를 채운다.
 * 이후 핸들러는 요청 본문의 userId 가 아니라 req.auth.id 만 신뢰한다.
 */
export const isAuthenticated = asyncHandler(async (req, _res, next) => {
  const header = req.get('authorization');
  const match = header ? BEARER_PATTERN.exec(header.trim()) : null;
  const token = match?.[1];
  if (!token) {
    throw unauthorized('Missing or malformed Authorization header');
  }

  const supabase = getSupabaseAdmin();
  const { data: userData, error: userError } = await supabase.auth.getUser(token);
  if (userError || !userData.user) {
    throw unauthorized('Invalid or expired access token');
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, email, name, user_type, is_active')
    .eq('id', userData.user.id)
    .maybeSingle<ProfileRow>();

  if (profileError) {
    throw internalError('Failed to load user profile');
  }
  if (!profile) {
    throw unauthorized('User profile not found');
  }
  if (!profile.is_active) {
    throw forbidden('This account is deactivated');
  }

  const authUser: AuthUser = {
    id: profile.id,
    email: profile.email,
    name: profile.name,
    userType: profile.user_type,
  };
  req.auth = authUser;
  next();
});

/**
 * :roomId 경로 파라미터의 방에 req.auth 사용자가 참여 중인지 확인한다.
 * 반드시 isAuthenticated 뒤에 연결한다.
 */
export const requireRoomMember = asyncHandler(async (req, _res, next) => {
  if (!req.auth) {
    throw unauthorized();
  }

  const roomId = req.params.roomId;
  if (!isValidUuid(roomId)) {
    throw badRequest('roomId must be a valid UUID', { field: 'roomId' });
  }

  const { data, error } = await getSupabaseAdmin()
    .from('room_members')
    .select('room_id')
    .eq('room_id', roomId)
    .eq('user_id', req.auth.id)
    .maybeSingle();

  if (error) {
    throw internalError('Failed to verify room membership');
  }
  if (!data) {
    throw forbidden('You are not a member of this room');
  }

  req.roomId = roomId.toLowerCase();
  next();
});

/**
 * 방장(주최자) 전용 경로. requireRoomMember 뒤에 연결한다.
 * 방 설정 변경, 초대 코드 재발급, 일정 확정 등.
 */
export const requireRoomOwner = asyncHandler(async (req, _res, next) => {
  if (!req.auth || !req.roomId) {
    throw unauthorized();
  }
  const ownerId = await getRoomOwnerId(req.roomId);
  if (ownerId !== req.auth.id) {
    throw forbidden('Only the room owner can do this');
  }
  next();
});
