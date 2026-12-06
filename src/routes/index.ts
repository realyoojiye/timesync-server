import { Router } from 'express';

import { getMe, patchMe } from '../controllers/me.controller';
import { isAuthenticated } from '../middleware/auth.middleware';
import { roomRouter } from './room.routes';

/** /api — 모든 경로에 Bearer 토큰 인증 필요 */
export const apiRouter = Router();
apiRouter.use(isAuthenticated);
apiRouter.get('/me', getMe);
apiRouter.patch('/me', patchMe);
apiRouter.use('/rooms', roomRouter);
