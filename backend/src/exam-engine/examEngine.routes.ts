import { Router } from 'express';
import { z } from 'zod';
import { authenticateJWT } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import { examAutosaveRateLimiter } from '../middleware/rateLimit.js';
import { withIdempotency } from '../middleware/idempotency.js';
import { validateBody } from '../middleware/validate.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { AppError } from '../middleware/errorHandler.js';
import type { AuthenticatedRequest } from '../types/index.js';
import { runCodeInIsolatedSandbox, type TestCase } from './codeSandbox.js';
import {
  autosaveStudentAnswer,
  finalizeExamAttempt,
  getStudentExamsCatalog,
  startOrResumeAttempt,
} from './examEngine.service.js';

export const examEngineRouter = Router();
examEngineRouter.use(authenticateJWT);

// Student Exams list (Live, Upcoming, Completed, General, Technical)
examEngineRouter.get(
  '/student/exams',
  requireRole('student'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const catalog = await getStudentExamsCatalog(req.user!.id);
      res.json(catalog);
    } catch (err) {
      next(err);
    }
  }
);

// Start or Resume Exam
examEngineRouter.post(
  '/student/exams/:assessmentId/start',
  requireRole('student'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const session = await startOrResumeAttempt(req.user!.id, String(req.params.assessmentId));
      res.json(session);
    } catch (err) {
      next(err);
    }
  }
);

// Autosave Answer (High-frequency endpoint with deduplication & offline sequence handling)
const autosaveSchema = z.object({
  assessmentQuestionId: z.string().uuid(),
  answerPayload: z.record(z.string(), z.unknown()).default({}),
  codeSubmission: z.string().optional(),
  codeLanguage: z.string().optional(),
  isCleared: z.boolean().optional(),
  isMarkedForReview: z.boolean().optional(),
  clientSequence: z.coerce.number().int().min(1),
  clientSavedAt: z.string().optional(),
});

examEngineRouter.post(
  '/attempts/:attemptId/autosave',
  requireRole('student'),
  examAutosaveRateLimiter,
  validateBody(autosaveSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const result = await autosaveStudentAnswer({
        userId: req.user!.id,
        attemptId: String(req.params.attemptId),
        ...req.body,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

// Switch / Complete Section (Handles section timer expiry & prevents returning to locked sections)
examEngineRouter.post(
  '/attempts/:attemptId/sections/switch',
  requireRole('student'),
  validateBody(
    z.object({
      completedSectionId: z.string().uuid().optional(),
      nextSectionId: z.string().uuid().optional(),
      nextSectionNumber: z.coerce.number().int().min(1).max(10),
      trigger: z.enum(['manual', 'timer_expired', 'section_complete']).optional().default('manual'),
    })
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const supabase = getSupabaseAdmin();
      const attemptId = String(req.params.attemptId);
      const trigger = req.body.trigger as 'manual' | 'timer_expired' | 'section_complete';

      if (req.body.completedSectionId) {
        const [{ data: secMeta }, { data: currentAttemptSec }] = await Promise.all([
          supabase
            .from('assessment_sections')
            .select('section_number, section_timer_minutes, allow_section_switch, prevent_return_to_completed')
            .eq('id', req.body.completedSectionId)
            .single(),
          supabase
            .from('exam_attempt_sections')
            .select('section_deadline_at')
            .eq('attempt_id', attemptId)
            .eq('section_id', req.body.completedSectionId)
            .maybeSingle(),
        ]);

        if (secMeta && secMeta.allow_section_switch === false && trigger === 'manual') {
          const isNextSequential = req.body.nextSectionNumber === Number(secMeta.section_number) + 1;
          const timerStillRunning =
            Boolean(secMeta.section_timer_minutes) &&
            Boolean(currentAttemptSec?.section_deadline_at) &&
            new Date(currentAttemptSec!.section_deadline_at as string).getTime() > Date.now() + 2000;
          if (!isNextSequential || timerStillRunning) {
            throw new AppError(
              'Section switching is restricted by the administrator until this section completes.',
              403
            );
          }
        }

        await supabase
          .from('exam_attempt_sections')
          .update({
            completed_at: new Date().toISOString(),
            is_locked: Boolean(secMeta?.prevent_return_to_completed),
          })
          .eq('attempt_id', attemptId)
          .eq('section_id', req.body.completedSectionId);
      }

      if (req.body.nextSectionId) {
        const { data: nextMeta } = await supabase
          .from('assessment_sections')
          .select('section_timer_minutes')
          .eq('id', req.body.nextSectionId)
          .single();

        const { data: nextAttemptSec } = await supabase
          .from('exam_attempt_sections')
          .select('*')
          .eq('attempt_id', attemptId)
          .eq('section_id', req.body.nextSectionId)
          .single();

        if (nextAttemptSec?.is_locked) {
          throw new AppError('Section is locked and cannot be revisited', 403);
        }

        if (nextAttemptSec && !nextAttemptSec.started_at) {
          const deadline = nextMeta?.section_timer_minutes
            ? new Date(Date.now() + nextMeta.section_timer_minutes * 60 * 1000).toISOString()
            : null;
          await supabase
            .from('exam_attempt_sections')
            .update({ started_at: new Date().toISOString(), section_deadline_at: deadline })
            .eq('id', nextAttemptSec.id);
        }
      }

      await supabase
        .from('exam_attempts')
        .update({ current_section_number: req.body.nextSectionNumber })
        .eq('id', attemptId);

      const { data: updatedSections } = await supabase
        .from('exam_attempt_sections')
        .select('*')
        .eq('attempt_id', attemptId)
        .order('section_number');

      res.json({ attemptSections: updatedSections ?? [] });
    } catch (err) {
      next(err);
    }
  }
);

// Log exam event (tab switch warning, offline/online recovery)
examEngineRouter.post(
  '/attempts/:attemptId/events',
  requireRole('student'),
  validateBody(z.object({ eventType: z.string().min(2), eventData: z.record(z.string(), z.unknown()).default({}) })),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const supabase = getSupabaseAdmin();
      const attemptId = String(req.params.attemptId);
      const { data: attempt } = await supabase
        .from('exam_attempts')
        .select('id, organization_id, student_id, tab_switch_count')
        .eq('id', attemptId)
        .single();
      if (!attempt) throw new AppError('Attempt not found', 404);

      await supabase.from('exam_events').insert({
        organization_id: attempt.organization_id,
        attempt_id: attempt.id,
        student_id: attempt.student_id,
        event_type: req.body.eventType,
        event_data: req.body.eventData,
      });

      if (req.body.eventType === 'tab_switch') {
        await supabase
          .from('exam_attempts')
          .update({ tab_switch_count: attempt.tab_switch_count + 1 })
          .eq('id', attempt.id);
      }

      res.json({ logged: true });
    } catch (err) {
      next(err);
    }
  }
);

// Run sample test cases in isolated sandbox for Technical Exam code/SQL questions
examEngineRouter.post(
  '/attempts/:attemptId/run-code',
  requireRole('student'),
  validateBody(
    z.object({
      questionId: z.string().uuid(),
      language: z.string().min(1),
      code: z.string().min(1),
    })
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const supabase = getSupabaseAdmin();
      const { data: question, error } = await supabase
        .from('question_bank')
        .select('sample_test_cases, execution_timeout_ms, max_submission_bytes')
        .eq('id', req.body.questionId)
        .single();
      if (error || !question) throw new AppError('Question not found', 404);

      const sandboxResult = await runCodeInIsolatedSandbox({
        language: req.body.language,
        code: req.body.code,
        testCases: (question.sample_test_cases ?? []) as TestCase[],
        timeoutMs: question.execution_timeout_ms,
        maxBytes: question.max_submission_bytes,
      });

      res.json(sandboxResult);
    } catch (err) {
      next(err);
    }
  }
);

// Submit Exam (Idempotent)
examEngineRouter.post(
  '/attempts/:attemptId/submit',
  requireRole('student'),
  withIdempotency('exam_submit'),
  validateBody(
    z.object({
      submissionMode: z.enum(['manual', 'auto_timer', 'auto_section']).default('manual'),
    })
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const idemKey = req.headers['idempotency-key'] ? String(req.headers['idempotency-key']) : undefined;
      const finalized = await finalizeExamAttempt(
        String(req.params.attemptId),
        req.body.submissionMode,
        idemKey
      );
      const safeResult =
        finalized.result && !finalized.result.published_to_student
          ? {
              id: finalized.result.id,
              attempt_id: finalized.result.attempt_id,
              assessment_id: finalized.result.assessment_id,
              grading_status: finalized.result.grading_status,
              published_to_student: false,
            }
          : finalized.result;
      res.json({ ...finalized, result: safeResult });
    } catch (err) {
      next(err);
    }
  }
);
