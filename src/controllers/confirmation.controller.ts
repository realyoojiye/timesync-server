import { createConfirmation, deleteConfirmation, listConfirmations } from '../services/confirmation.service';
import { asyncHandler } from '../utils/asyncHandler';
import { badRequest } from '../utils/httpError';
import { parseDate, parseHourRange, parseUuid } from '../utils/input';
import { authUserId, bodyObject, memberRoomId } from './helpers';

const NOTE_MAX = 200;

export const getConfirmations = asyncHandler(async (req, res) => {
  res.json(await listConfirmations(memberRoomId(req)));
});

/** 방장: POST /api/rooms/:roomId/confirmations { date, startHour, endHour, note? } */
export const postConfirmation = asyncHandler(async (req, res) => {
  const body = bodyObject(req);
  const date = parseDate(body.date, 'date');
  const { startHour, endHour } = parseHourRange(body.startHour, body.endHour);
  let note: string | null = null;
  if (body.note !== undefined && body.note !== null) {
    if (typeof body.note !== 'string') throw badRequest('note must be a string', { field: 'note' });
    const trimmed = body.note.trim();
    if (trimmed.length > NOTE_MAX) throw badRequest(`note must be at most ${NOTE_MAX} characters`, { field: 'note' });
    note = trimmed || null;
  }
  const confirmation = await createConfirmation(memberRoomId(req), authUserId(req), { date, startHour, endHour, note });
  res.status(201).json(confirmation);
});

/** 방장: DELETE /api/rooms/:roomId/confirmations/:confirmationId */
export const deleteConfirmationHandler = asyncHandler(async (req, res) => {
  const confirmationId = parseUuid(req.params.confirmationId, 'confirmationId');
  await deleteConfirmation(memberRoomId(req), confirmationId);
  res.status(204).end();
});
