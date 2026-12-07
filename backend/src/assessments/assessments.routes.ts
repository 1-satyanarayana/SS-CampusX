import { Router } from 'express';
import { z } from 'zod';
import { authenticateJWT } from '../middleware/auth.js';
import {
  requireAnyStaffPermissionOrAdmin,
  requireStaffPermissionOrAdmin,
  resolveOrganizationId,
} from '../middleware/rbac.js';
import { validateBody } from '../middleware/validate.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { AppError } from '../middleware/errorHandler.js';
import { recordAuditLog } from '../utils/audit.js';
import type { AuthenticatedRequest } from '../types/index.js';

export const assessmentsRouter = Router();
assessmentsRouter.use(authenticateJWT);

const GENERAL_TYPES = [
  'multiple_choice', 'multiple_select', 'true_false', 'matching', 'fill_in_blank',
  'short_answer', 'essay', 'ordering', 'labeling', 'calculation', 'case_study',
  'definition', 'practical',
] as const;

const TECHNICAL_TYPES = [
  'tech_multiple_choice', 'tech_multiple_select', 'code_completion', 'code_tracing',
  'debugging', 'write_code', 'sql_query', 'command_line', 'configuration',
  'network_diagram', 'troubleshooting', 'tech_calculation', 'tech_short_explanation',
] as const;

// List Assessments (General or Technical)
assessmentsRouter.get(
  '/',
  requireAnyStaffPermissionOrAdmin('create_exams', 'edit_exams', 'view_submissions', 'view_results', 'assign_exams'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      const kind = req.query.kind ? String(req.query.kind) : undefined;

      let query = supabase
        .from('assessments')
        .select('*, assessment_sections(*), exam_assignments(*, colleges(id, name, course))')
        .eq('organization_id', orgId)
        .neq('status', 'archived')
        .order('created_at', { ascending: false });

      if (kind === 'general' || kind === 'technical') {
        query = query.eq('assessment_kind', kind);
      }

      const { data, error } = await query;
      if (error) throw new AppError(error.message, 400);
      res.json({ assessments: data ?? [] });
    } catch (err) {
      next(err);
    }
  }
);

// Get Single Assessment with Sections and Questions
assessmentsRouter.get(
  '/:assessmentId',
  requireAnyStaffPermissionOrAdmin('create_exams', 'edit_exams', 'manage_questions', 'view_submissions', 'view_results'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const assessmentId = String(req.params.assessmentId);
      const supabase = getSupabaseAdmin();

      const { data: assessment, error } = await supabase
        .from('assessments')
        .select('*')
        .eq('id', assessmentId)
        .eq('organization_id', orgId)
        .single();
      if (error || !assessment) throw new AppError('Assessment not found', 404);

      const [sectionsRes, questionsRes, assignmentsRes] = await Promise.all([
        supabase.from('assessment_sections').select('*').eq('assessment_id', assessmentId).order('section_number'),
        supabase
          .from('assessment_questions')
          .select('*, question_bank(*, question_options(*))')
          .eq('assessment_id', assessmentId)
          .order('sort_order'),
        supabase
          .from('exam_assignments')
          .select('*, colleges(id, name, course)')
          .eq('assessment_id', assessmentId),
      ]);

      res.json({
        assessment,
        sections: sectionsRes.data ?? [],
        questions: questionsRes.data ?? [],
        assignments: assignmentsRes.data ?? [],
      });
    } catch (err) {
      next(err);
    }
  }
);

const createAssessmentSchema = z.object({
  assessmentKind: z.enum(['general', 'technical']),
  title: z.string().min(2).max(200),
  subjectId: z.string().uuid().optional().nullable(),
  subjectName: z.string().min(1).max(120),
  topic: z.string().max(200).optional(),
  description: z.string().max(2000).optional(),
  instructions: z.string().max(5000).optional(),
  examDate: z.string().optional(),
  openingAt: z.string().min(4).optional(),
  closingAt: z.string().min(4).optional(),
  totalDurationMinutes: z.coerce.number().int().min(1).max(1440),
  totalMarks: z.coerce.number().min(0).default(100),
  passMarks: z.coerce.number().min(0).default(40),
  negativeMarkingEnabled: z.boolean().default(false),
  negativeMarksPerQuestion: z.coerce.number().min(0).default(0),
  maxAttempts: z.coerce.number().int().min(1).max(100).default(1),
  randomQuestions: z.boolean().default(false),
  shuffleQuestions: z.boolean().default(false),
  shuffleOptions: z.boolean().default(false),
  autoSubmit: z.boolean().default(true),
  allowReviewAfterSubmit: z.boolean().default(false),
  showCorrectAnswersAfterSubmit: z.boolean().default(false),
  openInNewTab: z.boolean().default(false),
});

assessmentsRouter.post(
  '/',
  requireStaffPermissionOrAdmin('create_exams'),
  validateBody(createAssessmentSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      const defaultOpen = new Date();
      const defaultClose = new Date(defaultOpen.getTime() + 365 * 24 * 60 * 60 * 1000);

      const { data, error } = await supabase
        .from('assessments')
        .insert({
          organization_id: orgId,
          assessment_kind: req.body.assessmentKind,
          title: req.body.title.trim(),
          subject_id: req.body.subjectId ?? null,
          subject_name: req.body.subjectName.trim(),
          topic: req.body.topic ?? null,
          description: req.body.description ?? null,
          instructions: req.body.instructions ?? null,
          exam_date: req.body.examDate ?? null,
          opening_at: req.body.openingAt ?? defaultOpen.toISOString(),
          closing_at: req.body.closingAt ?? defaultClose.toISOString(),
          total_duration_minutes: req.body.totalDurationMinutes,
          total_marks: req.body.totalMarks,
          pass_marks: req.body.passMarks,
          negative_marking_enabled: req.body.negativeMarkingEnabled,
          negative_marks_per_question: req.body.negativeMarksPerQuestion,
          max_attempts: req.body.maxAttempts,
          random_questions: req.body.randomQuestions,
          shuffle_questions: req.body.shuffleQuestions,
          shuffle_options: req.body.shuffleOptions,
          auto_submit: req.body.autoSubmit,
          allow_review_after_submit: req.body.allowReviewAfterSubmit,
          show_correct_answers_after_submit: req.body.showCorrectAnswersAfterSubmit,
          open_in_new_tab: req.body.openInNewTab,
          status: 'draft',
          created_by: req.user!.id,
        })
        .select('*')
        .single();

      if (error) throw new AppError(error.message, 400);
      await recordAuditLog({
        req,
        organizationId: orgId,
        actorId: req.user!.id,
        action: 'create_assessment',
        resourceType: 'assessment',
        resourceId: data.id,
        details: { title: data.title, kind: data.assessment_kind },
      });
      res.status(201).json({ assessment: data });
    } catch (err) {
      next(err);
    }
  }
);

assessmentsRouter.patch(
  '/:assessmentId',
  requireStaffPermissionOrAdmin('edit_exams'),
  validateBody(createAssessmentSchema.partial()),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const assessmentId = String(req.params.assessmentId);
      const supabase = getSupabaseAdmin();

      const patch: Record<string, unknown> = {};
      if (req.body.title) patch.title = req.body.title.trim();
      if (req.body.subjectName) patch.subject_name = req.body.subjectName.trim();
      if (req.body.topic !== undefined) patch.topic = req.body.topic;
      if (req.body.description !== undefined) patch.description = req.body.description;
      if (req.body.instructions !== undefined) patch.instructions = req.body.instructions;
      if (req.body.openingAt) patch.opening_at = req.body.openingAt;
      if (req.body.closingAt) patch.closing_at = req.body.closingAt;
      if (req.body.totalDurationMinutes) patch.total_duration_minutes = req.body.totalDurationMinutes;
      if (typeof req.body.totalMarks === 'number') patch.total_marks = req.body.totalMarks;
      if (typeof req.body.passMarks === 'number') patch.pass_marks = req.body.passMarks;
      if (typeof req.body.negativeMarkingEnabled === 'boolean') patch.negative_marking_enabled = req.body.negativeMarkingEnabled;
      if (typeof req.body.negativeMarksPerQuestion === 'number') patch.negative_marks_per_question = req.body.negativeMarksPerQuestion;
      if (req.body.maxAttempts) patch.max_attempts = req.body.maxAttempts;
      if (typeof req.body.randomQuestions === 'boolean') patch.random_questions = req.body.randomQuestions;
      if (typeof req.body.shuffleQuestions === 'boolean') patch.shuffle_questions = req.body.shuffleQuestions;
      if (typeof req.body.shuffleOptions === 'boolean') patch.shuffle_options = req.body.shuffleOptions;
      if (typeof req.body.autoSubmit === 'boolean') patch.auto_submit = req.body.autoSubmit;
      if (typeof req.body.showCorrectAnswersAfterSubmit === 'boolean') patch.show_correct_answers_after_submit = req.body.showCorrectAnswersAfterSubmit;
      if (typeof req.body.openInNewTab === 'boolean') patch.open_in_new_tab = req.body.openInNewTab;

      const { data, error } = await supabase
        .from('assessments')
        .update(patch)
        .eq('id', assessmentId)
        .eq('organization_id', orgId)
        .select('*')
        .single();
      if (error) throw new AppError(error.message, 400);
      res.json({ assessment: data });
    } catch (err) {
      next(err);
    }
  }
);

// Publish / Unpublish / Archive
assessmentsRouter.post(
  '/:assessmentId/status',
  requireAnyStaffPermissionOrAdmin('publish_exams', 'unpublish_exams', 'archive_exams'),
  validateBody(z.object({ status: z.enum(['draft', 'published', 'archived']) })),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const assessmentId = String(req.params.assessmentId);
      const supabase = getSupabaseAdmin();

      const patch: Record<string, unknown> = { status: req.body.status };
      if (req.body.status === 'published') {
        patch.published_at = new Date().toISOString();
      }

      const { data, error } = await supabase
        .from('assessments')
        .update(patch)
        .eq('id', assessmentId)
        .eq('organization_id', orgId)
        .select('*')
        .single();
      if (error) throw new AppError(error.message, 400);

      if (req.body.status === 'published') {
        await supabase.from('announcements').insert({
          organization_id: orgId,
          title: 'New Examination Published',
          message: `${data.title} (${data.subject_name}) is scheduled and open from ${new Date(data.opening_at).toLocaleString()}.`,
          announcement_type: 'exam_available',
          target_route: '/student/exams',
          target_resource_id: data.id,
          created_by: req.user!.id,
        });
      }

      res.json({ assessment: data });
    } catch (err) {
      next(err);
    }
  }
);

// Sections (1 to 10)
const sectionSchema = z.object({
  sectionNumber: z.coerce.number().int().min(1).max(10),
  sectionName: z.string().min(1).max(150),
  sectionTopic: z.string().max(200).optional(),
  instructions: z.string().max(2000).optional(),
  questionCount: z.coerce.number().int().min(0).default(0),
  sectionMarks: z.coerce.number().min(0).default(0),
  sectionNegativeMarks: z.coerce.number().min(0).default(0),
  sectionTimerMinutes: z.coerce.number().int().min(1).max(600).optional().nullable(),
  hasOptionalTimer: z.boolean().default(false),
  allowQuestionNavigation: z.boolean().default(true),
  allowQuestionReview: z.boolean().default(true),
  allowSectionSwitch: z.boolean().default(true),
  autoSwitchToNext: z.boolean().default(true),
  preventReturnToCompleted: z.boolean().default(false),
});

assessmentsRouter.post(
  '/:assessmentId/sections',
  requireStaffPermissionOrAdmin('edit_exams'),
  validateBody(sectionSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const assessmentId = String(req.params.assessmentId);
      const supabase = getSupabaseAdmin();

      const { data, error } = await supabase
        .from('assessment_sections')
        .upsert(
          {
            organization_id: orgId,
            assessment_id: assessmentId,
            section_number: req.body.sectionNumber,
            section_name: req.body.sectionName.trim(),
            section_topic: req.body.sectionTopic ?? null,
            instructions: req.body.instructions ?? null,
            question_count: req.body.questionCount,
            section_marks: req.body.sectionMarks,
            section_negative_marks: req.body.sectionNegativeMarks,
            section_timer_minutes: req.body.sectionTimerMinutes ?? null,
            has_optional_timer: req.body.hasOptionalTimer,
            allow_question_navigation: req.body.allowQuestionNavigation,
            allow_question_review: req.body.allowQuestionReview,
            allow_section_switch: req.body.allowSectionSwitch,
            auto_switch_to_next: req.body.autoSwitchToNext,
            prevent_return_to_completed: req.body.preventReturnToCompleted,
          },
          { onConflict: 'assessment_id,section_number' }
        )
        .select('*')
        .single();

      if (error) throw new AppError(error.message, 400);
      res.status(201).json({ section: data });
    } catch (err) {
      next(err);
    }
  }
);

// Question Creation & Question Bank
const createQuestionSchema = z.object({
  assessmentId: z.string().uuid().optional(),
  sectionId: z.string().uuid().optional(),
  assessmentKind: z.enum(['general', 'technical']),
  generalType: z.enum(GENERAL_TYPES).optional().nullable(),
  technicalType: z.enum(TECHNICAL_TYPES).optional().nullable(),
  questionText: z.string().min(1),
  questionImageUrl: z.string().optional().nullable(),
  formulaLatex: z.string().optional().nullable(),
  marks: z.coerce.number().min(0).optional().default(1),
  negativeMarks: z.coerce.number().min(0).default(0),
  individualTimerSeconds: z.coerce.number().int().min(1).optional().nullable(),
  explanation: z.string().optional().nullable(),
  correctAnswer: z.unknown().default({}),
  requiresManualGrading: z.boolean().default(false),
  programmingLanguage: z.enum(['python', 'java', 'c', 'cpp', 'javascript', 'sql', 'bash', 'yaml', 'json']).optional().nullable(),
  starterCode: z.string().optional().nullable(),
  sampleTestCases: z.array(z.object({ input: z.string(), expectedOutput: z.string(), sqlSetup: z.string().optional() })).default([]),
  hiddenTestCases: z.array(z.object({ input: z.string(), expectedOutput: z.string(), sqlSetup: z.string().optional() })).default([]),
  executionTimeoutMs: z.coerce.number().int().min(500).max(15000).default(3000),
  maxSubmissionBytes: z.coerce.number().int().min(1024).max(524288).default(65536),
  diagramLabels: z.array(z.string()).default([]),
  isBankItem: z.boolean().default(true),
  options: z
    .array(
      z.object({
        optionKey: z.string().min(1),
        optionText: z.string().min(1),
        optionImageUrl: z.string().optional().nullable(),
        formulaLatex: z.string().optional().nullable(),
        isCorrect: z.boolean().default(false),
        matchPairText: z.string().optional().nullable(),
        sortOrder: z.coerce.number().int().default(0),
      })
    )
    .default([]),
});

assessmentsRouter.post(
  '/questions',
  requireStaffPermissionOrAdmin('manage_questions'),
  validateBody(createQuestionSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();

      const { data: q, error: qErr } = await supabase
        .from('question_bank')
        .insert({
          organization_id: orgId,
          assessment_kind: req.body.assessmentKind,
          general_type: req.body.assessmentKind === 'general' ? req.body.generalType : null,
          technical_type: req.body.assessmentKind === 'technical' ? req.body.technicalType : null,
          question_text: req.body.questionText,
          question_image_url: req.body.questionImageUrl ?? null,
          formula_latex: req.body.formulaLatex ?? null,
          marks: req.body.marks,
          negative_marks: req.body.negativeMarks,
          individual_timer_seconds: req.body.individualTimerSeconds ?? null,
          explanation: req.body.explanation ?? null,
          correct_answer: req.body.correctAnswer ?? {},
          requires_manual_grading: req.body.requiresManualGrading,
          programming_language: req.body.programmingLanguage ?? null,
          starter_code: req.body.starterCode ?? null,
          sample_test_cases: req.body.sampleTestCases ?? [],
          hidden_test_cases: req.body.hiddenTestCases ?? [],
          execution_timeout_ms: req.body.executionTimeoutMs,
          max_submission_bytes: req.body.maxSubmissionBytes,
          diagram_labels: req.body.diagramLabels ?? [],
          is_bank_item: req.body.isBankItem,
          created_by: req.user!.id,
        })
        .select('*')
        .single();

      if (qErr || !q) throw new AppError(qErr?.message || 'Failed to save question', 400);

      if (req.body.options.length > 0) {
        const optionRows = req.body.options.map((opt: z.infer<typeof createQuestionSchema>['options'][number], idx: number) => ({
          organization_id: orgId,
          question_id: q.id,
          option_key: opt.optionKey,
          option_text: opt.optionText,
          option_image_url: opt.optionImageUrl ?? null,
          formula_latex: opt.formulaLatex ?? null,
          is_correct: opt.isCorrect,
          match_pair_text: opt.matchPairText ?? null,
          sort_order: opt.sortOrder ?? idx,
        }));
        const { error: optErr } = await supabase.from('question_options').insert(optionRows);
        if (optErr) throw new AppError(optErr.message, 400);
      }

      let assessmentQuestion = null;
      if (req.body.assessmentId && req.body.sectionId) {
        const { count } = await supabase
          .from('assessment_questions')
          .select('id', { count: 'exact', head: true })
          .eq('section_id', req.body.sectionId);

        const { data: aq, error: aqErr } = await supabase
          .from('assessment_questions')
          .insert({
            organization_id: orgId,
            assessment_id: req.body.assessmentId,
            section_id: req.body.sectionId,
            question_id: q.id,
            sort_order: (count ?? 0) + 1,
          })
          .select('*')
          .single();
        if (aqErr) throw new AppError(aqErr.message, 400);
        assessmentQuestion = aq;
      }

      res.status(201).json({ question: q, assessmentQuestion });
    } catch (err) {
      next(err);
    }
  }
);

assessmentsRouter.patch(
  '/questions/:questionId',
  requireStaffPermissionOrAdmin('manage_questions'),
  validateBody(
    createQuestionSchema.extend({
      assessmentQuestionId: z.string().uuid().optional(),
    })
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const questionId = String(req.params.questionId);
      const supabase = getSupabaseAdmin();

      const { data: q, error: qErr } = await supabase
        .from('question_bank')
        .update({
          assessment_kind: req.body.assessmentKind,
          general_type: req.body.assessmentKind === 'general' ? req.body.generalType : null,
          technical_type: req.body.assessmentKind === 'technical' ? req.body.technicalType : null,
          question_text: req.body.questionText,
          question_image_url: req.body.questionImageUrl ?? null,
          formula_latex: req.body.formulaLatex ?? null,
          marks: req.body.marks,
          negative_marks: req.body.negativeMarks,
          individual_timer_seconds: req.body.individualTimerSeconds ?? null,
          explanation: req.body.explanation ?? null,
          correct_answer: req.body.correctAnswer ?? {},
          requires_manual_grading: req.body.requiresManualGrading,
          programming_language: req.body.programmingLanguage ?? null,
          starter_code: req.body.starterCode ?? null,
          sample_test_cases: req.body.sampleTestCases ?? [],
          hidden_test_cases: req.body.hiddenTestCases ?? [],
          execution_timeout_ms: req.body.executionTimeoutMs,
          max_submission_bytes: req.body.maxSubmissionBytes,
          diagram_labels: req.body.diagramLabels ?? [],
          updated_at: new Date().toISOString(),
        })
        .eq('id', questionId)
        .eq('organization_id', orgId)
        .select('*')
        .maybeSingle();

      if (qErr) throw new AppError(qErr.message, 400);
      if (!q) throw new AppError('Question not found', 404);

      await supabase
        .from('question_options')
        .delete()
        .eq('question_id', questionId)
        .eq('organization_id', orgId);

      if (req.body.options.length > 0) {
        const optionRows = req.body.options.map(
          (opt: z.infer<typeof createQuestionSchema>['options'][number], idx: number) => ({
            organization_id: orgId,
            question_id: questionId,
            option_key: opt.optionKey,
            option_text: opt.optionText,
            option_image_url: opt.optionImageUrl ?? null,
            formula_latex: opt.formulaLatex ?? null,
            is_correct: opt.isCorrect,
            match_pair_text: opt.matchPairText ?? null,
            sort_order: opt.sortOrder ?? idx,
          })
        );
        const { error: optErr } = await supabase.from('question_options').insert(optionRows);
        if (optErr) throw new AppError(optErr.message, 400);
      }

      if (req.body.assessmentQuestionId && req.body.sectionId) {
        await supabase
          .from('assessment_questions')
          .update({ section_id: req.body.sectionId })
          .eq('id', req.body.assessmentQuestionId)
          .eq('organization_id', orgId);
      }

      res.json({ question: q });
    } catch (err) {
      next(err);
    }
  }
);

assessmentsRouter.get(
  '/question-bank/list',
  requireStaffPermissionOrAdmin('manage_questions'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      let query = supabase
        .from('question_bank')
        .select('*, question_options(*)')
        .eq('organization_id', orgId)
        .eq('is_bank_item', true)
        .order('created_at', { ascending: false })
        .limit(200);
      if (req.query.kind) query = query.eq('assessment_kind', String(req.query.kind));
      const { data, error } = await query;
      if (error) throw new AppError(error.message, 400);
      res.json({ questions: data ?? [] });
    } catch (err) {
      next(err);
    }
  }
);

assessmentsRouter.post(
  '/:assessmentId/sections/:sectionId/attach-question',
  requireStaffPermissionOrAdmin('manage_questions'),
  validateBody(z.object({ questionId: z.string().uuid() })),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      const { count } = await supabase
        .from('assessment_questions')
        .select('id', { count: 'exact', head: true })
        .eq('section_id', String(req.params.sectionId));

      const { data, error } = await supabase
        .from('assessment_questions')
        .insert({
          organization_id: orgId,
          assessment_id: String(req.params.assessmentId),
          section_id: String(req.params.sectionId),
          question_id: req.body.questionId,
          sort_order: (count ?? 0) + 1,
        })
        .select('*')
        .single();
      if (error) throw new AppError(error.message, 400);
      res.status(201).json({ assessmentQuestion: data });
    } catch (err) {
      next(err);
    }
  }
);

assessmentsRouter.post(
  '/:assessmentId/sections/:sectionId/reorder',
  requireStaffPermissionOrAdmin('manage_questions'),
  validateBody(z.object({ orderedAssessmentQuestionIds: z.array(z.string().uuid()).min(1) })),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      const ids = req.body.orderedAssessmentQuestionIds as string[];
      await Promise.all(
        ids.map((aqId, idx) =>
          supabase
            .from('assessment_questions')
            .update({ sort_order: idx + 1 })
            .eq('id', aqId)
            .eq('organization_id', orgId)
        )
      );
      res.json({ reordered: true });
    } catch (err) {
      next(err);
    }
  }
);

assessmentsRouter.delete(
  '/:assessmentId/questions/:assessmentQuestionId',
  requireStaffPermissionOrAdmin('manage_questions'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      await supabase
        .from('assessment_questions')
        .delete()
        .eq('id', String(req.params.assessmentQuestionId))
        .eq('organization_id', orgId);
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  }
);

// College-wise Exam Assignment
assessmentsRouter.post(
  '/:assessmentId/assign',
  requireStaffPermissionOrAdmin('assign_exams'),
  validateBody(
    z.object({
      collegeId: z.string().uuid(),
      branchNames: z.array(z.string()).default([]),
      sectionNames: z.array(z.string()).default([]),
      passOutYears: z.array(z.coerce.number().int()).default([]),
      studentIds: z.array(z.string().uuid()).default([]),
      extraTimeMinutes: z.coerce.number().int().min(0).default(0),
      additionalAttempts: z.coerce.number().int().min(0).default(0),
      openingAt: z.string().min(4).optional().nullable(),
      closingAt: z.string().min(4).optional().nullable(),
    })
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const assessmentId = String(req.params.assessmentId);
      const supabase = getSupabaseAdmin();

      if (req.body.openingAt && req.body.closingAt) {
        if (new Date(req.body.closingAt) <= new Date(req.body.openingAt)) {
          throw new AppError('Closing date & time must be after opening date & time', 400);
        }
      }

      const { data, error } = await supabase
        .from('exam_assignments')
        .upsert(
          {
            organization_id: orgId,
            assessment_id: assessmentId,
            college_id: req.body.collegeId,
            branch_names: req.body.branchNames,
            section_names: req.body.sectionNames,
            pass_out_years: req.body.passOutYears,
            student_ids: req.body.studentIds,
            extra_time_minutes: req.body.extraTimeMinutes,
            additional_attempts: req.body.additionalAttempts,
            opening_at: req.body.openingAt ?? null,
            closing_at: req.body.closingAt ?? null,
            assigned_by: req.user!.id,
          },
          { onConflict: 'assessment_id,college_id' }
        )
        .select('*')
        .single();
      if (error) throw new AppError(error.message, 400);
      res.json({ assignment: data });
    } catch (err) {
      next(err);
    }
  }
);

assessmentsRouter.delete(
  '/:assessmentId/assign/:collegeId',
  requireStaffPermissionOrAdmin('assign_exams'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      await supabase
        .from('exam_assignments')
        .delete()
        .eq('assessment_id', String(req.params.assessmentId))
        .eq('college_id', String(req.params.collegeId))
        .eq('organization_id', orgId);
      res.json({ removed: true });
    } catch (err) {
      next(err);
    }
  }
);

// Grant student accommodation (Extra time / Additional attempts)
assessmentsRouter.post(
  '/:assessmentId/accommodations',
  requireAnyStaffPermissionOrAdmin('grant_extra_time', 'grant_additional_attempts', 'manage_accommodations'),
  validateBody(
    z.object({
      studentId: z.string().uuid(),
      extraTimeMinutes: z.coerce.number().int().min(0).default(0),
      additionalAttempts: z.coerce.number().int().min(0).default(0),
      notes: z.string().max(500).optional(),
    })
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      const { data, error } = await supabase
        .from('exam_accommodations')
        .upsert(
          {
            organization_id: orgId,
            assessment_id: String(req.params.assessmentId),
            student_id: req.body.studentId,
            extra_time_minutes: req.body.extraTimeMinutes,
            additional_attempts: req.body.additionalAttempts,
            notes: req.body.notes ?? null,
            granted_by: req.user!.id,
          },
          { onConflict: 'assessment_id,student_id' }
        )
        .select('*')
        .single();
      if (error) throw new AppError(error.message, 400);
      res.json({ accommodation: data });
    } catch (err) {
      next(err);
    }
  }
);
