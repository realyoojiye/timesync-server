import { Router } from 'express';

import { deleteComment, getComments, patchComment, postComment } from '../controllers/comment.controller';
import {
  deleteConfirmationHandler,
  getConfirmations,
  postConfirmation,
} from '../controllers/confirmation.controller';
import {
  deleteMember,
  deleteRoomHandler,
  getRoom,
  getRooms,
  patchMyMember,
  patchRoom,
  postInviteCode,
  postJoinRoom,
  postRoom,
} from '../controllers/room.controller';
import {
  getSchedules,
  getWeeklyTemplate,
  putDailySchedule,
  putWeeklyTemplate,
} from '../controllers/schedule.controller';
import { requireRoomMember, requireRoomOwner } from '../middleware/auth.middleware';

/** /api/rooms/:roomId/... — requireRoomMember 를 통과한 멤버만 */
const memberRouter = Router({ mergeParams: true });
memberRouter.get('/', getRoom);
memberRouter.patch('/', requireRoomOwner, patchRoom);
memberRouter.delete('/', requireRoomOwner, deleteRoomHandler);
memberRouter.post('/invite-code', requireRoomOwner, postInviteCode);
memberRouter.patch('/members/me', patchMyMember);
memberRouter.delete('/members/:userId', deleteMember);
memberRouter.get('/confirmations', getConfirmations);
memberRouter.post('/confirmations', requireRoomOwner, postConfirmation);
memberRouter.delete('/confirmations/:confirmationId', requireRoomOwner, deleteConfirmationHandler);
memberRouter.get('/schedules', getSchedules);
memberRouter.put('/schedules/:date', putDailySchedule);
memberRouter.get('/weekly-template', getWeeklyTemplate);
memberRouter.put('/weekly-template', putWeeklyTemplate);
memberRouter.get('/comments', getComments);
memberRouter.post('/comments', postComment);
memberRouter.patch('/comments/:commentId', patchComment);
memberRouter.delete('/comments/:commentId', deleteComment);

export const roomRouter = Router();
roomRouter.get('/', getRooms);
roomRouter.post('/', postRoom);
// '/join' 은 '/:roomId' 보다 먼저 등록해야 방 ID로 오인되지 않는다.
roomRouter.post('/join', postJoinRoom);
roomRouter.use('/:roomId', requireRoomMember, memberRouter);
