import type { NextFunction, Request, RequestHandler, Response } from 'express';

type AsyncRequestHandler = (req: Request, res: Response, next: NextFunction) => Promise<unknown>;

/**
 * async 핸들러에서 발생한 오류를 next(err)로 넘겨 error.middleware 가 처리하게 한다.
 * (Express 5는 reject된 Promise를 자동으로 넘기지만, 동작을 명시적으로 고정하기 위해 사용한다.)
 */
export function asyncHandler(handler: AsyncRequestHandler): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}
