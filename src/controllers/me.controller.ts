import { getProfile, updateProfileName } from '../services/profile.service';
import { asyncHandler } from '../utils/asyncHandler';
import { parseNonEmptyString } from '../utils/input';
import { authUserId, bodyObject } from './helpers';

/** profiles_name_length_check 와 같은 상한 */
export const PROFILE_NAME_MAX = 50;

export const getMe = asyncHandler(async (req, res) => {
  res.json(await getProfile(authUserId(req)));
});

/** PATCH /api/me { name } — 내 표시 이름 변경 (앞뒤 공백 제거, 1~50자) */
export const patchMe = asyncHandler(async (req, res) => {
  const userId = authUserId(req);
  const body = bodyObject(req);
  const name = parseNonEmptyString(body.name, 'name', PROFILE_NAME_MAX);
  res.json(await updateProfileName(userId, name));
});
