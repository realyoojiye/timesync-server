import { deleteMyComment, listComments, updateMyComment, upsertMyComment } from '../services/comment.service';
import { asyncHandler } from '../utils/asyncHandler';
import { parseDate, parseNonEmptyString, parseUuid } from '../utils/input';
import { authUserId, bodyObject, memberRoomId, queryValue } from './helpers';

const MAX_COMMENT_LENGTH = 500;

export const getComments = asyncHandler(async (req, res) => {
  const date = parseDate(queryValue(req, 'date'), 'date');
  res.json(await listComments(memberRoomId(req), date));
});

/** 날짜당 1개: 처음 쓰면 201, 이미 있으면 덮어쓰고 200 */
export const postComment = asyncHandler(async (req, res) => {
  const body = bodyObject(req);
  const date = parseDate(body.date, 'date');
  const content = parseNonEmptyString(body.content, 'content', MAX_COMMENT_LENGTH);
  const { comment, created } = await upsertMyComment(memberRoomId(req), authUserId(req), date, content);
  res.status(created ? 201 : 200).json(comment);
});

export const patchComment = asyncHandler(async (req, res) => {
  const commentId = parseUuid(req.params.commentId, 'commentId');
  const content = parseNonEmptyString(bodyObject(req).content, 'content', MAX_COMMENT_LENGTH);
  res.json(await updateMyComment(memberRoomId(req), authUserId(req), commentId, content));
});

export const deleteComment = asyncHandler(async (req, res) => {
  const commentId = parseUuid(req.params.commentId, 'commentId');
  await deleteMyComment(memberRoomId(req), authUserId(req), commentId);
  res.status(204).end();
});
