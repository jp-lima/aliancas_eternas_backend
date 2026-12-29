import { Router } from 'express';
import { requireAuth } from '../../middlewares/auth.js';
import { requireJson, requireJsonOrEmpty } from '../../middlewares/json.js';
import { requireTrustedOrigin } from '../../middlewares/origin.js';
import { authLimiter, refreshLimiter } from '../../middlewares/rate-limit.js';
import { validateBody } from '../../middlewares/validate.js';
import * as controller from './auth.controller.js';
import { loginSchema, registerSchema } from './auth.schemas.js';

export const authRouter = Router();

authRouter.use(requireTrustedOrigin);

authRouter.post(
  '/register',
  authLimiter,
  requireJson,
  validateBody(registerSchema),
  controller.register,
);
authRouter.post(
  '/login',
  authLimiter,
  requireJson,
  validateBody(loginSchema),
  controller.login,
);
authRouter.post('/refresh', refreshLimiter, requireJsonOrEmpty, controller.refresh);
authRouter.post('/logout', requireJsonOrEmpty, controller.logout);
authRouter.get('/me', requireAuth, controller.me);
