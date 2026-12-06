import {
  createRoom,
  deleteRoom,
  getRoomDetail,
  joinRoom,
  listMyRooms,
  regenerateInviteCode,
  removeMember,
  setMyNickname,
  updateRoom,
  type UpdateRoomInput,
} from '../services/room.service';
import { asyncHandler } from '../utils/asyncHandler';
import { badRequest } from '../utils/httpError';
import {
  parseInviteCode,
  parseMaxMembers,
  parseMonth,
  parseNickname,
  parseNonEmptyString,
  parseUuid,
} from '../utils/input';
import { authUserId, bodyObject, memberRoomId } from './helpers';

const TITLE_MAX = 100;

export const postRoom = asyncHandler(async (req, res) => {
  const body = bodyObject(req);
  const input = {
    title: parseNonEmptyString(body.title, 'title', TITLE_MAX),
    targetMonth: parseMonth(body.targetMonth, 'targetMonth'),
    maxMembers: parseMaxMembers(body.maxMembers),
  };
  res.status(201).json(await createRoom(authUserId(req), input));
});

export const getRooms = asyncHandler(async (req, res) => {
  res.json(await listMyRooms(authUserId(req)));
});

/** POST /api/rooms/join { inviteCode } — 정원이 차면 409 ROOM_FULL */
export const postJoinRoom = asyncHandler(async (req, res) => {
  const inviteCode = parseInviteCode(bodyObject(req).inviteCode);
  res.json(await joinRoom(authUserId(req), inviteCode));
});

export const getRoom = asyncHandler(async (req, res) => {
  res.json(await getRoomDetail(memberRoomId(req)));
});

/** 방장: PATCH /api/rooms/:roomId { title?, targetMonth?, maxMembers? } */
export const patchRoom = asyncHandler(async (req, res) => {
  const body = bodyObject(req);
  const input: UpdateRoomInput = {};
  if (body.title !== undefined) input.title = parseNonEmptyString(body.title, 'title', TITLE_MAX);
  if (body.targetMonth !== undefined) input.targetMonth = parseMonth(body.targetMonth, 'targetMonth');
  if ('maxMembers' in body) input.maxMembers = parseMaxMembers(body.maxMembers);
  if (Object.keys(input).length === 0) throw badRequest('Give at least one of title, targetMonth, maxMembers');
  res.json(await updateRoom(memberRoomId(req), input));
});

/** 방장: DELETE /api/rooms/:roomId */
export const deleteRoomHandler = asyncHandler(async (req, res) => {
  await deleteRoom(memberRoomId(req));
  res.status(204).end();
});

/** 방장: POST /api/rooms/:roomId/invite-code — 새 코드 발급 */
export const postInviteCode = asyncHandler(async (req, res) => {
  res.json(await regenerateInviteCode(memberRoomId(req)));
});

/** PATCH /api/rooms/:roomId/members/me { nickname } — null·빈 문자열이면 기본 이름으로 */
export const patchMyMember = asyncHandler(async (req, res) => {
  const body = bodyObject(req);
  if (!('nickname' in body)) throw badRequest('nickname is required (null to reset)', { field: 'nickname' });
  res.json(await setMyNickname(memberRoomId(req), authUserId(req), parseNickname(body.nickname)));
});

/** DELETE /api/rooms/:roomId/members/:userId — 본인이면 나가기, 다른 사람이면 방장만 내보내기 */
export const deleteMember = asyncHandler(async (req, res) => {
  const targetId = parseUuid(req.params.userId, 'userId');
  await removeMember(memberRoomId(req), authUserId(req), targetId);
  res.status(204).end();
});
