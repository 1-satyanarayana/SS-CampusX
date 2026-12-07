import { Router } from 'express';
import { z } from 'zod';
import { authenticateJWT } from '../middleware/auth.js';
import { authRateLimiter } from '../middleware/rateLimit.js';
import { validateBody } from '../middleware/validate.js';
import type { AuthenticatedRequest } from '../types/index.js';
import { getCurrentUserContext, loginWithEmailOrUserId, triggerSecureBootstrap } from './auth.service.js';
import { getSupabaseAdmin, getSupabaseAnon } from '../config/supabase.js';
import { env } from '../config/env.js';

export const authRouter = Router();

const loginSchema = z.object({
  identifier: z.string().min(2),
  password: z.string().min(6),
});

authRouter.post('/login', authRateLimiter, validateBody(loginSchema), async (req, res, next) => {
  try {
    const result = await loginWithEmailOrUserId(req.body.identifier, req.body.password);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.post(
  '/refresh',
  validateBody(z.object({ refreshToken: z.string().min(10) })),
  async (req, res, next) => {
    try {
      const supabase = getSupabaseAnon();
      const { data, error } = await supabase.auth.refreshSession({
        refresh_token: req.body.refreshToken,
      });
      if (error || !data.session) {
        res.status(401).json({ error: error?.message || 'Unable to refresh session' });
        return;
      }
      res.json({
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token,
        expiresAt: data.session.expires_at,
      });
    } catch (err) {
      next(err);
    }
  }
);

authRouter.post(
  '/forgot-password',
  authRateLimiter,
  validateBody(z.object({ email: z.string().email() })),
  async (req, res, next) => {
    try {
      const supabase = getSupabaseAnon();
      await supabase.auth.resetPasswordForEmail(req.body.email, {
        redirectTo: `${env.FRONTEND_ORIGIN}/auth/set-password`,
      });
      res.json({ message: 'If an account exists for that email, a password reset link has been sent.' });
    } catch (err) {
      next(err);
    }
  }
);

authRouter.post(
  '/complete-password-setup',
  authenticateJWT,
  validateBody(z.object({ newPassword: z.string().min(8).max(128) })),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const supabase = getSupabaseAdmin();
      const { error } = await supabase.auth.admin.updateUserById(req.user!.id, {
        password: req.body.newPassword,
      });
      if (error) throw error;
      await supabase
        .from('profiles')
        .update({ must_reset_password: false })
        .eq('id', req.user!.id);
      res.json({ message: 'Password updated successfully' });
    } catch (err) {
      next(err);
    }
  }
);

authRouter.post('/bootstrap-superhost', authRateLimiter, async (req, res, next) => {
  try {
    const token = req.headers['x-bootstrap-token'] as string | undefined;
    const result = await triggerSecureBootstrap(token);
    res.json({
      message: result.alreadyExisted
        ? 'Super Host account already exists'
        : 'Super Host account invited; check email to verify and set password',
      email: result.email,
      userId: result.userId,
    });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/me', authenticateJWT, async (req: AuthenticatedRequest, res, next) => {
  try {
    const context = await getCurrentUserContext(req.user!);
    res.json(context);
  } catch (err) {
    next(err);
  }
});
