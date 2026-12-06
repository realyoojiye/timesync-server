import { getSupabaseAdmin } from '../config/supabase';
import type { ProfileDto } from '../types/api';
import { notFound } from '../utils/httpError';
import { unwrap } from '../utils/supabaseError';
import { type ProfileRow, toProfileDto } from './mappers';

export async function getProfile(userId: string): Promise<ProfileDto> {
  const row = unwrap<ProfileRow | null>(
    await getSupabaseAdmin()
      .from('profiles')
      .select('id, email, name, avatar, provider, user_type')
      .eq('id', userId)
      .maybeSingle(),
    'Failed to load profile',
  );
  if (!row) throw notFound('Profile not found');
  return toProfileDto(row);
}

/** 내 표시 이름 변경. 방 멤버 목록·코멘트 작성자 이름은 profiles 를 조인하므로 바로 반영된다. */
export async function updateProfileName(userId: string, name: string): Promise<ProfileDto> {
  const row = unwrap<ProfileRow | null>(
    await getSupabaseAdmin()
      .from('profiles')
      .update({ name })
      .eq('id', userId)
      .select('id, email, name, avatar, provider, user_type')
      .maybeSingle(),
    'Failed to update profile',
  );
  if (!row) throw notFound('Profile not found');
  return toProfileDto(row);
}
