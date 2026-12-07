import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { authenticateJWT } from '../middleware/auth.js';
import {
  ensureStaffCollegeAccess,
  requireAnyStaffPermissionOrAdmin,
  requireRole,
  requireStaffPermissionOrAdmin,
  resolveOrganizationId,
} from '../middleware/rbac.js';
import { validateBody } from '../middleware/validate.js';
import { getSupabaseAdmin } from '../config/supabase.js';
import { buildExcelBuffer, buildMultiSheetExcelBuffer, parseExcelBuffer } from '../utils/excel.js';
import { AppError } from '../middleware/errorHandler.js';
import type { AuthenticatedRequest } from '../types/index.js';
import {
  fetchSectionResultsForAttempt,
  finalizeExamAttempt,
} from '../exam-engine/examEngine.service.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

export const resultsRouter = Router();
resultsRouter.use(authenticateJWT);

// College-wise & Complete Assessment Results for Admin/Staff
resultsRouter.get(
  '/assessments',
  requireAnyStaffPermissionOrAdmin('view_results', 'grade_exams', 'view_submissions'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      const collegeId = req.query.collegeId ? String(req.query.collegeId) : undefined;
      if (collegeId) ensureStaffCollegeAccess(req, collegeId);

      let query = supabase
        .from('assessment_results')
        .select('*, students!inner(id, roll_number, student_name, branch_name, section_name, pass_out_year), assessments!inner(id, title, subject_name, assessment_kind, pass_marks), colleges!inner(id, name)')
        .eq('organization_id', orgId)
        .order('obtained_marks', { ascending: req.query.sort === 'asc' });

      if (collegeId) query = query.eq('college_id', collegeId);
      if (req.query.assessmentId) query = query.eq('assessment_id', String(req.query.assessmentId));
      if (req.query.branch) query = query.eq('students.branch_name', String(req.query.branch));
      if (req.query.section) query = query.eq('students.section_name', String(req.query.section));
      if (req.query.year) query = query.eq('students.pass_out_year', Number(req.query.year));
      if (req.query.rollNumber) query = query.ilike('students.roll_number', `%${String(req.query.rollNumber)}%`);

      const { data, error } = await query;
      if (error) throw new AppError(error.message, 400);

      const enriched = await Promise.all(
        (data ?? []).map(async (r) => {
          let secList = Array.isArray(r.section_results) ? r.section_results : [];
          if (secList.length === 0 && r.attempt_id && r.assessment_id) {
            secList = await fetchSectionResultsForAttempt(r.attempt_id, r.assessment_id);
            if (secList.length > 0) {
              await supabase
                .from('assessment_results')
                .update({ section_results: secList })
                .eq('id', r.id);
            }
          }
          return { ...r, section_results: secList };
        })
      );

      res.json({ results: enriched });
    } catch (err) {
      next(err);
    }
  }
);

// Bulk accept / publish or hide assessment results for students (Admin action)
resultsRouter.post(
  '/assessments/publish-all',
  requireAnyStaffPermissionOrAdmin('view_results', 'grade_exams', 'regrade_exams'),
  validateBody(
    z.object({
      assessmentId: z.string().uuid().optional(),
      collegeId: z.string().uuid().optional(),
      published: z.boolean().default(true),
    })
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      const { assessmentId, collegeId, published } = req.body as {
        assessmentId?: string;
        collegeId?: string;
        published: boolean;
      };
      if (collegeId) ensureStaffCollegeAccess(req, collegeId);

      let query = supabase
        .from('assessment_results')
        .update({ published_to_student: published })
        .eq('organization_id', orgId)
        .eq('published_to_student', !published);

      if (assessmentId) query = query.eq('assessment_id', assessmentId);
      if (collegeId) {
        query = query.eq('college_id', collegeId);
      } else if (req.user?.role === 'staff' && req.user.assignedCollegeIds?.length) {
        query = query.in('college_id', req.user.assignedCollegeIds);
      }

      const { data, error } = await query.select('id, attempt_id, published_to_student');
      if (error) throw new AppError(error.message, 400);
      res.json({ updatedCount: (data ?? []).length, published });
    } catch (err) {
      next(err);
    }
  }
);

async function loadAuthorizedResult(orgId: string, resultId: string, req: AuthenticatedRequest) {
  const supabase = getSupabaseAdmin();
  const { data: existing, error: fetchErr } = await supabase
    .from('assessment_results')
    .select('id, attempt_id, assessment_id, college_id, total_marks, obtained_marks, published_to_student')
    .eq('id', resultId)
    .eq('organization_id', orgId)
    .single();
  if (fetchErr || !existing) throw new AppError('Result not found', 404);
  ensureStaffCollegeAccess(req, existing.college_id);
  return existing;
}

// Accept / publish or hide a single student's assessment result (Admin action)
resultsRouter.post(
  '/:resultId/publish',
  requireAnyStaffPermissionOrAdmin('view_results', 'grade_exams', 'regrade_exams'),
  validateBody(
    z.object({
      published: z.boolean().default(true),
    })
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      const { published } = req.body as { published: boolean };
      const existing = await loadAuthorizedResult(orgId, String(req.params.resultId), req);

      const { data: updated, error: updateErr } = await supabase
        .from('assessment_results')
        .update({ published_to_student: published })
        .eq('id', existing.id)
        .eq('organization_id', orgId)
        .select('id, attempt_id, published_to_student')
        .single();
      if (updateErr) throw new AppError(updateErr.message, 400);
      res.json({ result: updated });
    } catch (err) {
      next(err);
    }
  }
);

// Edit individual student result marks & recalculates percentage/pass status (Admin action)
resultsRouter.patch(
  '/:resultId',
  requireAnyStaffPermissionOrAdmin('grade_exams', 'regrade_exams'),
  validateBody(
    z.object({
      obtainedMarks: z.number().min(0).optional(),
      totalMarks: z.number().positive().optional(),
      publishedToStudent: z.boolean().optional(),
      sectionResults: z
        .array(
          z.object({
            sectionId: z.string(),
            sectionNumber: z.number().int().min(1),
            sectionName: z.string(),
            totalQuestions: z.number().int().min(0),
            attemptedQuestions: z.number().int().min(0),
            unattemptedQuestions: z.number().int().min(0),
            maxMarks: z.number().min(0),
            obtainedMarks: z.number().min(0),
          })
        )
        .optional(),
    })
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      const existing = await loadAuthorizedResult(orgId, String(req.params.resultId), req);
      const { obtainedMarks, totalMarks, publishedToStudent, sectionResults } = req.body as {
        obtainedMarks?: number;
        totalMarks?: number;
        publishedToStudent?: boolean;
        sectionResults?: Array<{
          sectionId: string;
          sectionNumber: number;
          sectionName: string;
          totalQuestions: number;
          attemptedQuestions: number;
          unattemptedQuestions: number;
          maxMarks: number;
          obtainedMarks: number;
        }>;
      };

      let normalizedSections:
        | Array<{
            sectionId: string;
            sectionNumber: number;
            sectionName: string;
            totalQuestions: number;
            attemptedQuestions: number;
            unattemptedQuestions: number;
            maxMarks: number;
            obtainedMarks: number;
            percentage: number;
          }>
        | undefined;
      let resolvedObtained = obtainedMarks;

      if (sectionResults && sectionResults.length > 0) {
        normalizedSections = sectionResults.map((s) => {
          const maxM = Number(s.maxMarks || 0);
          const obtM = Math.max(0, Number(s.obtainedMarks || 0));
          return {
            ...s,
            maxMarks: maxM,
            obtainedMarks: obtM,
            percentage: maxM > 0 ? Math.min(100, Math.round((obtM / maxM) * 10000) / 100) : 0,
          };
        });
        if (resolvedObtained === undefined) {
          resolvedObtained = Number(
            normalizedSections.reduce((sum, s) => sum + s.obtainedMarks, 0).toFixed(2)
          );
        }
      }

      if (resolvedObtained === undefined) {
        throw new AppError('obtainedMarks or sectionResults is required', 400);
      }

      const resolvedTotal = Number(totalMarks ?? existing.total_marks ?? 0);
      if (resolvedObtained > resolvedTotal && resolvedTotal > 0) {
        throw new AppError(`Obtained marks cannot exceed total marks (${resolvedTotal})`, 400);
      }

      const { data: assessmentRow } = await supabase
        .from('assessments')
        .select('pass_marks')
        .eq('id', existing.assessment_id)
        .maybeSingle();

      const passMarks = Number(assessmentRow?.pass_marks ?? 0);
      const percentage = resolvedTotal > 0 ? Math.round((resolvedObtained / resolvedTotal) * 10000) / 100 : 0;
      const passed = resolvedObtained >= passMarks;

      const patch: Record<string, unknown> = {
        total_marks: resolvedTotal,
        obtained_marks: resolvedObtained,
        percentage,
        passed,
        grading_status: 'graded',
        updated_at: new Date().toISOString(),
      };
      if (normalizedSections) {
        patch.section_results = normalizedSections;
      }
      if (typeof publishedToStudent === 'boolean') {
        patch.published_to_student = publishedToStudent;
      }

      const { data: updated, error: updateErr } = await supabase
        .from('assessment_results')
        .update(patch)
        .eq('id', existing.id)
        .eq('organization_id', orgId)
        .select('*')
        .single();
      if (updateErr) throw new AppError(updateErr.message, 400);
      res.json({ result: updated });
    } catch (err) {
      next(err);
    }
  }
);

// Clear an individual student's result and exam attempt so they can restart cleanly (Admin action)
resultsRouter.delete(
  '/:resultId',
  requireAnyStaffPermissionOrAdmin('regrade_exams', 'grade_exams'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      const existing = await loadAuthorizedResult(orgId, String(req.params.resultId), req);

      const { error: delErr } = await supabase
        .from('exam_attempts')
        .delete()
        .eq('id', existing.attempt_id)
        .eq('organization_id', orgId);
      if (delErr) throw new AppError(delErr.message, 400);

      res.json({ cleared: true, resultId: existing.id, attemptId: existing.attempt_id });
    } catch (err) {
      next(err);
    }
  }
);

// Individual Result Question-wise Review (checks permission & exam settings for students)
resultsRouter.get('/attempts/:attemptId/review', async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = resolveOrganizationId(req);
    const attemptId = String(req.params.attemptId);
    const supabase = getSupabaseAdmin();

    const { data: result, error } = await supabase
      .from('assessment_results')
      .select('*, assessments(*), students(*)')
      .eq('attempt_id', attemptId)
      .eq('organization_id', orgId)
      .single();

    if (error || !result) throw new AppError('Result not found', 404);

    if (req.user?.role === 'student') {
      if (result.students?.user_id !== req.user.id) {
        throw new AppError('You can only view your own result', 403);
      }
      if (!result.published_to_student) {
        throw new AppError('Result is pending manual evaluation', 403);
      }
    }

    const showCorrect =
      req.user?.role !== 'student' || Boolean(result.assessments?.show_correct_answers_after_submit);

    const [aqRes, answersRes, manualRes] = await Promise.all([
      supabase
        .from('assessment_questions')
        .select('*, question_bank(*, question_options(*))')
        .eq('assessment_id', result.assessment_id)
        .order('sort_order'),
      supabase.from('student_exam_answers').select('*').eq('attempt_id', attemptId),
      supabase.from('manual_grading').select('*').eq('result_id', result.id),
    ]);

    const items = (aqRes.data ?? []).map((aq) => {
      const qb = aq.question_bank;
      const ans = (answersRes.data ?? []).find((a) => a.assessment_question_id === aq.id) ?? null;
      const mg = (manualRes.data ?? []).find((m) => m.assessment_question_id === aq.id) ?? null;

      return {
        assessmentQuestionId: aq.id,
        questionText: qb.question_text,
        formulaLatex: qb.formula_latex,
        questionType: qb.general_type || qb.technical_type,
        marks: aq.marks_override ?? qb.marks,
        studentAnswer: ans?.answer_payload ?? null,
        codeSubmission: ans?.code_submission ?? null,
        sandboxResult: ans?.sandbox_result ?? null,
        marksAwarded: ans?.marks_awarded ?? 0,
        isCorrect: ans?.is_correct ?? null,
        manualGrading: mg,
        ...(showCorrect
          ? {
              correctAnswer: qb.correct_answer,
              explanation: qb.explanation,
              options: qb.question_options,
            }
          : {
              options: (qb.question_options ?? []).map((o: { id: string; option_key: string; option_text: string }) => ({
                id: o.id,
                option_key: o.option_key,
                option_text: o.option_text,
              })),
            }),
      };
    });

    let sectionResults = Array.isArray(result.section_results) ? result.section_results : [];
    if (sectionResults.length === 0) {
      sectionResults = await fetchSectionResultsForAttempt(attemptId, result.assessment_id);
      if (sectionResults.length > 0) {
        await supabase
          .from('assessment_results')
          .update({ section_results: sectionResults })
          .eq('id', result.id);
      }
    }

    res.json({ result, showCorrectAnswers: showCorrect, sectionResults, questions: items });
  } catch (err) {
    next(err);
  }
});

// Manual Grading & Regrading
resultsRouter.get(
  '/manual-grading/pending',
  requireAnyStaffPermissionOrAdmin('grade_exams', 'regrade_exams'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      const { data, error } = await supabase
        .from('manual_grading')
        .select('*, student_exam_answers(*), assessment_questions(*, question_bank(question_text, explanation)), assessment_results!inner(*, students(roll_number, student_name), assessments(title, pass_marks))')
        .eq('organization_id', orgId)
        .eq('status', 'manual_pending')
        .order('created_at', { ascending: true });
      if (error) throw new AppError(error.message, 400);
      res.json({ pending: data ?? [] });
    } catch (err) {
      next(err);
    }
  }
);

resultsRouter.post(
  '/manual-grading/:gradingId',
  requireAnyStaffPermissionOrAdmin('grade_exams', 'regrade_exams'),
  validateBody(
    z.object({
      awardedMarks: z.coerce.number().min(0),
      feedback: z.string().max(2000).optional(),
    })
  ),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const gradingId = String(req.params.gradingId);
      const supabase = getSupabaseAdmin();

      const { data: mg, error: mgErr } = await supabase
        .from('manual_grading')
        .select('*')
        .eq('id', gradingId)
        .eq('organization_id', orgId)
        .single();
      if (mgErr || !mg) throw new AppError('Manual grading item not found', 404);
      if (req.body.awardedMarks > Number(mg.max_marks)) {
        throw new AppError(`Awarded marks cannot exceed max marks (${mg.max_marks})`, 400);
      }

      const nowIso = new Date().toISOString();
      await supabase
        .from('manual_grading')
        .update({
          awarded_marks: req.body.awardedMarks,
          feedback: req.body.feedback ?? null,
          status: mg.status === 'graded' ? 'regraded' : 'graded',
          graded_by: req.user!.id,
          graded_at: nowIso,
        })
        .eq('id', mg.id);

      await supabase
        .from('student_exam_answers')
        .update({ marks_awarded: req.body.awardedMarks, is_correct: req.body.awardedMarks > 0 })
        .eq('id', mg.answer_id);

      // Recompute overall assessment_result totals
      const { data: resultRow } = await supabase
        .from('assessment_results')
        .select('*, assessments(pass_marks)')
        .eq('id', mg.result_id)
        .single();

      if (resultRow) {
        const [{ data: allGradings }, { data: allAnswers }] = await Promise.all([
          supabase.from('manual_grading').select('status, awarded_marks').eq('result_id', resultRow.id),
          supabase.from('student_exam_answers').select('marks_awarded').eq('attempt_id', resultRow.attempt_id),
        ]);

        const stillPending = (allGradings ?? []).some((g) => g.status === 'manual_pending');
        const manualSum = (allGradings ?? []).reduce((sum, g) => sum + Number(g.awarded_marks ?? 0), 0);
        const totalObtained = Math.max(
          0,
          Number((allAnswers ?? []).reduce((sum, a) => sum + Number(a.marks_awarded ?? 0), 0).toFixed(2))
        );
        const totalMarks = Number(resultRow.total_marks || 100);
        const percentage = totalMarks > 0 ? Number(Math.min(100, (totalObtained / totalMarks) * 100).toFixed(2)) : 0;
        const passMarks = Number(resultRow.assessments?.pass_marks ?? 0);
        const updatedSectionResults = await fetchSectionResultsForAttempt(
          resultRow.attempt_id,
          resultRow.assessment_id
        );

        await supabase
          .from('assessment_results')
          .update({
            manual_graded_marks: manualSum,
            obtained_marks: totalObtained,
            percentage,
            passed: totalObtained >= passMarks,
            grading_status: stillPending ? 'manual_pending' : 'graded',
            section_results: updatedSectionResults,
          })
          .eq('id', resultRow.id);
      }

      res.json({ graded: true });
    } catch (err) {
      next(err);
    }
  }
);

// Regrade objective attempt
resultsRouter.post(
  '/attempts/:attemptId/regrade',
  requireStaffPermissionOrAdmin('regrade_exams'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const attemptId = String(req.params.attemptId);
      const supabase = getSupabaseAdmin();
      await supabase.from('exam_submissions').delete().eq('attempt_id', attemptId);
      await supabase.from('assessment_results').delete().eq('attempt_id', attemptId);
      const regraded = await finalizeExamAttempt(attemptId, 'admin_force');
      res.json(regraded);
    } catch (err) {
      next(err);
    }
  }
);

// Export Assessment Results to Excel (College-wise or Organization-wide)
resultsRouter.get(
  '/assessments/export',
  requireAnyStaffPermissionOrAdmin('export_results', 'view_results'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const supabase = getSupabaseAdmin();
      let query = supabase
        .from('assessment_results')
        .select('*, students!inner(roll_number, student_name, branch_name, section_name, pass_out_year), assessments!inner(title, subject_name), colleges!inner(name)')
        .eq('organization_id', orgId)
        .order('percentage', { ascending: false });

      if (req.query.collegeId) query = query.eq('college_id', String(req.query.collegeId));
      if (req.query.assessmentId) query = query.eq('assessment_id', String(req.query.assessmentId));

      const { data, error } = await query;
      if (error) throw new AppError(error.message, 400);

      const sectionWiseRows: Array<Record<string, unknown>> = [];
      const rows = await Promise.all(
        (data ?? []).map(async (r) => {
          let secList = Array.isArray(r.section_results) ? (r.section_results as Array<Record<string, unknown>>) : [];
          if (secList.length === 0 && r.attempt_id && r.assessment_id) {
            secList = (await fetchSectionResultsForAttempt(r.attempt_id, r.assessment_id)) as unknown as Array<
              Record<string, unknown>
            >;
            if (secList.length > 0) {
              await supabase
                .from('assessment_results')
                .update({ section_results: secList })
                .eq('id', r.id);
            }
          }

          const baseRow: Record<string, unknown> = {
            College: r.colleges?.name ?? '',
            'Exam Title': r.assessments?.title ?? '',
            Subject: r.assessments?.subject_name ?? '',
            'Roll Number': r.students?.roll_number ?? '',
            'Student Name': r.students?.student_name ?? '',
            Branch: r.students?.branch_name ?? '',
            Section: r.students?.section_name ?? '',
            'Pass-out Year': r.students?.pass_out_year ?? '',
            'Total Marks': r.total_marks,
            'Student Marks': r.obtained_marks,
            Percentage: `${r.percentage}%`,
            'Result Status': r.passed ? 'Pass' : 'Fail',
            'Grading Status': r.grading_status,
          };

          for (const sec of secList) {
            const label = `S${String(sec.sectionNumber)}: ${String(sec.sectionName)}`;
            baseRow[label] = `${String(sec.obtainedMarks)} / ${String(sec.maxMarks)} (${String(sec.percentage)}%)`;
            sectionWiseRows.push({
              College: r.colleges?.name ?? '',
              'Exam Title': r.assessments?.title ?? '',
              Subject: r.assessments?.subject_name ?? '',
              'Roll Number': r.students?.roll_number ?? '',
              'Student Name': r.students?.student_name ?? '',
              'Section #': sec.sectionNumber,
              'Section Name': sec.sectionName,
              Questions: sec.totalQuestions,
              Attempted: sec.attemptedQuestions,
              Unattempted: sec.unattemptedQuestions,
              'Max Marks': sec.maxMarks,
              'Obtained Marks': sec.obtainedMarks,
              'Section %': `${String(sec.percentage)}%`,
            });
          }

          return baseRow;
        })
      );

      const buf = buildMultiSheetExcelBuffer([
        { name: 'Exam_Results', rows },
        { name: 'Section_Wise_Results', rows: sectionWiseRows },
      ]);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="exam_results_section_wise.xlsx"');
      res.send(buf);
    } catch (err) {
      next(err);
    }
  }
);

function getExcelCell(row: Record<string, unknown>, candidates: string[]): unknown {
  const lowered = new Map<string, unknown>();
  for (const [k, v] of Object.entries(row)) {
    lowered.set(k.trim().toLowerCase(), v);
  }
  for (const name of candidates) {
    const hit = lowered.get(name.trim().toLowerCase());
    if (hit !== undefined && hit !== null && String(hit).trim() !== '') {
      return hit;
    }
  }
  return undefined;
}

export interface ExcelSectionMeta {
  sectionId: string;
  sectionNumber: number;
  sectionName: string;
  totalQuestions: number;
  maxMarks: number;
}

export interface ParsedExcelSectionResult {
  sectionId: string;
  sectionNumber: number;
  sectionName: string;
  totalQuestions: number;
  attemptedQuestions: number;
  unattemptedQuestions: number;
  maxMarks: number;
  obtainedMarks: number;
  percentage: number;
}

function parseNumericMarksValue(rawVal: unknown): number | undefined {
  if (rawVal === undefined || rawVal === null) return undefined;
  if (typeof rawVal === 'number') return rawVal;
  const trimmed = String(rawVal).replace(/,/g, '').trim();
  if (!trimmed) return undefined;
  if (/^(?:-|–|—|n\/?a|ab|absent|none)$/i.test(trimmed)) return 0;
  // Support exported "7.5 / 10 (75%)" or "8/10" format cleanly
  const slashMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)\s*\//);
  if (slashMatch) return Number(slashMatch[1]);
  const unitMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)\s*(?:marks?|pts?)?$/i);
  if (unitMatch) return Number(unitMatch[1]);
  return Number(trimmed);
}

function getSectionExcelCell(row: Record<string, unknown>, sec: ExcelSectionMeta): unknown {
  const candidates = [
    `S${sec.sectionNumber}: ${sec.sectionName} Marks`,
    `S${sec.sectionNumber}: ${sec.sectionName}`,
    `${sec.sectionName} Marks`,
    `S${sec.sectionNumber} Marks`,
    `S${sec.sectionNumber}`,
    `Section ${sec.sectionNumber} Marks`,
    `Section ${sec.sectionNumber}`,
  ];
  if (sec.sectionName.trim().toLowerCase() !== 'section') {
    candidates.push(sec.sectionName);
  }
  const exactHit = getExcelCell(row, candidates);
  if (exactHit !== undefined) return exactHit;

  const prefix = `s${sec.sectionNumber}:`;
  for (const [k, v] of Object.entries(row)) {
    const cleanKey = k.trim().toLowerCase();
    if (cleanKey.startsWith(prefix) && v !== undefined && v !== null && String(v).trim() !== '') {
      return v;
    }
  }
  return undefined;
}

async function loadAssessmentExcelSectionsMeta(assessmentId: string): Promise<ExcelSectionMeta[]> {
  const supabase = getSupabaseAdmin();
  const [secRes, aqRes] = await Promise.all([
    supabase
      .from('assessment_sections')
      .select('id, section_number, section_name, section_marks')
      .eq('assessment_id', assessmentId)
      .order('section_number'),
    supabase
      .from('assessment_questions')
      .select('id, section_id, marks_override, question_bank(marks)')
      .eq('assessment_id', assessmentId),
  ]);

  const countBySec = new Map<string, { totalQ: number; maxM: number }>();
  for (const aq of aqRes.data ?? []) {
    if (!aq.section_id) continue;
    const qbRaw = aq.question_bank as { marks?: number | null } | Array<{ marks?: number | null }> | null;
    const qb = Array.isArray(qbRaw) ? qbRaw[0] : qbRaw;
    const m = Number(aq.marks_override ?? qb?.marks ?? 0);
    const cur = countBySec.get(aq.section_id) ?? { totalQ: 0, maxM: 0 };
    cur.totalQ += 1;
    cur.maxM += m;
    countBySec.set(aq.section_id, cur);
  }

  return (secRes.data ?? []).map((s) => {
    const stats = countBySec.get(s.id) ?? { totalQ: 0, maxM: 0 };
    const resolvedMax = Number((stats.maxM > 0 ? stats.maxM : s.section_marks ?? 0).toFixed(2));
    return {
      sectionId: s.id,
      sectionNumber: s.section_number,
      sectionName: s.section_name,
      totalQuestions: stats.totalQ,
      maxMarks: resolvedMax,
    };
  });
}

export function parseAssessmentResultExcelRow(
  row: Record<string, unknown>,
  defaultTotalMarks: number,
  passMarks: number,
  sectionsMeta: ExcelSectionMeta[] = []
):
  | { skip: true }
  | { ok: false; rollNumber: string; error: string }
  | {
      ok: true;
      rollNumber: string;
      totalMarks: number;
      obtainedMarks: number;
      percentage: number;
      passed: boolean;
      sectionResults?: ParsedExcelSectionResult[];
    } {
  const rawRoll = getExcelCell(row, ['Roll Number', 'Roll No', 'roll_number', 'rollNumber', 'Roll']);
  const rollNumber = rawRoll !== undefined ? String(rawRoll).trim() : '';

  const sectionCells = sectionsMeta.map((sec) => ({
    sec,
    rawVal: getSectionExcelCell(row, sec),
  }));
  const hasAnySectionMark = sectionCells.some((c) => c.rawVal !== undefined);
  const rawMarks = getExcelCell(row, ['Student Marks', 'Obtained Marks', 'Marks', 'obtained_marks', 'Score']);

  if (!rollNumber && !hasAnySectionMark && rawMarks === undefined) {
    return { skip: true };
  }
  if (!rollNumber) {
    return { ok: false, rollNumber: '', error: 'Missing Roll Number' };
  }
  if (!hasAnySectionMark && rawMarks === undefined) {
    return { skip: true };
  }

  const rawTotal = getExcelCell(row, ['Total Marks', 'total_marks', 'Max Marks']);
  const totalMarks = rawTotal !== undefined ? (parseNumericMarksValue(rawTotal) ?? NaN) : defaultTotalMarks;
  if (!Number.isFinite(totalMarks) || totalMarks <= 0) {
    return { ok: false, rollNumber, error: 'Total Marks must be greater than 0' };
  }

  let obtainedMarks = 0;
  let sectionResults: ParsedExcelSectionResult[] | undefined;

  if (hasAnySectionMark) {
    sectionResults = [];
    for (const { sec, rawVal } of sectionCells) {
      const parsedSec = rawVal === undefined ? 0 : parseNumericMarksValue(rawVal);
      const secObtained = parsedSec === undefined ? 0 : parsedSec;
      if (!Number.isFinite(secObtained) || secObtained < 0) {
        return {
          ok: false,
          rollNumber,
          error: `S${sec.sectionNumber}: ${sec.sectionName} marks must be 0 or greater`,
        };
      }
      if (sec.maxMarks > 0 && secObtained > sec.maxMarks) {
        return {
          ok: false,
          rollNumber,
          error: `S${sec.sectionNumber} marks (${secObtained}) exceed max marks (${sec.maxMarks})`,
        };
      }
      const roundedObt = Number(secObtained.toFixed(2));
      const pct = sec.maxMarks > 0 ? Math.min(100, Math.round((roundedObt / sec.maxMarks) * 10000) / 100) : 0;
      sectionResults.push({
        sectionId: sec.sectionId,
        sectionNumber: sec.sectionNumber,
        sectionName: sec.sectionName,
        totalQuestions: sec.totalQuestions,
        attemptedQuestions: roundedObt > 0 ? sec.totalQuestions : 0,
        unattemptedQuestions: roundedObt > 0 ? 0 : sec.totalQuestions,
        maxMarks: sec.maxMarks,
        obtainedMarks: roundedObt,
        percentage: pct,
      });
      obtainedMarks += roundedObt;
    }
    obtainedMarks = Number(obtainedMarks.toFixed(2));
  } else {
    const parsedTotalObtained = parseNumericMarksValue(rawMarks);
    obtainedMarks = parsedTotalObtained === undefined ? NaN : parsedTotalObtained;
    if (!Number.isFinite(obtainedMarks) || obtainedMarks < 0) {
      return { ok: false, rollNumber, error: 'Student Marks must be 0 or greater' };
    }
  }

  if (obtainedMarks > totalMarks) {
    return { ok: false, rollNumber, error: `Student Marks (${obtainedMarks}) exceed Total Marks (${totalMarks})` };
  }

  const percentage = Math.round((obtainedMarks / totalMarks) * 10000) / 100;
  return {
    ok: true,
    rollNumber,
    totalMarks,
    obtainedMarks,
    percentage,
    passed: obtainedMarks >= passMarks,
    sectionResults,
  };
}

// Download pre-filled Excel template for editing/uploading exam results per College + Assessment
resultsRouter.get(
  '/assessments/:assessmentId/college/:collegeId/excel-template',
  requireAnyStaffPermissionOrAdmin('view_results', 'export_results', 'grade_exams', 'regrade_exams'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const orgId = resolveOrganizationId(req);
      const assessmentId = String(req.params.assessmentId);
      const collegeId = String(req.params.collegeId);
      ensureStaffCollegeAccess(req, collegeId);
      const supabase = getSupabaseAdmin();

      const [{ data: assessment }, { data: students }, { data: existingResults }, sectionsMeta] = await Promise.all([
        supabase
          .from('assessments')
          .select('id, title, total_marks')
          .eq('id', assessmentId)
          .eq('organization_id', orgId)
          .single(),
        supabase
          .from('students')
          .select('id, roll_number, student_name, branch_name, section_name')
          .eq('organization_id', orgId)
          .eq('college_id', collegeId)
          .eq('is_archived', false)
          .order('roll_number'),
        supabase
          .from('assessment_results')
          .select('student_id, total_marks, obtained_marks, section_results')
          .eq('organization_id', orgId)
          .eq('assessment_id', assessmentId)
          .eq('college_id', collegeId),
        loadAssessmentExcelSectionsMeta(assessmentId),
      ]);

      if (!assessment) throw new AppError('Assessment not found', 404);

      const resByStudent = new Map((existingResults ?? []).map((r) => [r.student_id, r]));
      const rows = (students ?? []).map((st) => {
        const hit = resByStudent.get(st.id);
        const secList = Array.isArray(hit?.section_results)
          ? (hit.section_results as Array<{ sectionNumber: number; obtainedMarks: number }>)
          : [];
        const rowObj: Record<string, unknown> = {
          'Roll Number': st.roll_number,
          Name: st.student_name,
          Branch: st.branch_name,
          Section: st.section_name,
          'Total Marks': hit ? hit.total_marks : assessment.total_marks,
        };
        for (const sec of sectionsMeta) {
          const matchedSec = secList.find((s) => s.sectionNumber === sec.sectionNumber);
          rowObj[`S${sec.sectionNumber}: ${sec.sectionName} Marks`] = matchedSec ? matchedSec.obtainedMarks : '';
        }
        rowObj['Student Marks'] = hit ? hit.obtained_marks : '';
        return rowObj;
      });

      const sampleRow: Record<string, unknown> = {
        'Roll Number': '22CS001',
        Name: 'Sample Student',
        Branch: 'CSE',
        Section: 'A',
        'Total Marks': assessment.total_marks ?? 100,
      };
      for (const sec of sectionsMeta) {
        sampleRow[`S${sec.sectionNumber}: ${sec.sectionName} Marks`] = sec.maxMarks;
      }
      sampleRow['Student Marks'] = assessment.total_marks ?? 100;

      const templateRows = rows.length > 0 ? rows : [sampleRow];

      const buf = buildExcelBuffer(templateRows, 'Student_Marks');
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="assessment_results_upload.xlsx"');
      res.send(buf);
    } catch (err) {
      next(err);
    }
  }
);

// Upload Excel file to edit existing or import new student results (supports section-wise marks)
resultsRouter.post(
  '/assessments/:assessmentId/college/:collegeId/upload-excel',
  requireAnyStaffPermissionOrAdmin('grade_exams', 'regrade_exams'),
  upload.single('file'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.file) throw new AppError('Excel file is required', 400);
      const orgId = resolveOrganizationId(req);
      const assessmentId = String(req.params.assessmentId);
      const collegeId = String(req.params.collegeId);
      ensureStaffCollegeAccess(req, collegeId);
      const supabase = getSupabaseAdmin();

      const rawRows = parseExcelBuffer(req.file.buffer);
      if (rawRows.length === 0) throw new AppError('Excel file contains no rows', 400);

      const [
        { data: assessment },
        { data: students },
        { data: existingResults },
        { data: existingAttempts },
        sectionsMeta,
      ] = await Promise.all([
        supabase
          .from('assessments')
          .select('id, total_marks, pass_marks')
          .eq('id', assessmentId)
          .eq('organization_id', orgId)
          .single(),
        supabase
          .from('students')
          .select('id, roll_number')
          .eq('organization_id', orgId)
          .eq('college_id', collegeId)
          .eq('is_archived', false),
        supabase
          .from('assessment_results')
          .select('id, student_id, section_results')
          .eq('organization_id', orgId)
          .eq('assessment_id', assessmentId)
          .eq('college_id', collegeId),
        supabase
          .from('exam_attempts')
          .select('student_id, attempt_number')
          .eq('organization_id', orgId)
          .eq('assessment_id', assessmentId)
          .eq('college_id', collegeId),
        loadAssessmentExcelSectionsMeta(assessmentId),
      ]);

      if (!assessment) throw new AppError('Assessment not found', 404);

      const defaultTotal = Number(assessment.total_marks || 100);
      const passMarks = Number(assessment.pass_marks || 0);
      const studentByRoll = new Map(
        (students ?? []).map((s) => [String(s.roll_number).trim().toLowerCase(), s])
      );
      const resultByStudent = new Map((existingResults ?? []).map((r) => [r.student_id, r]));
      const maxAttemptByStudent = new Map<string, number>();
      for (const att of existingAttempts ?? []) {
        const prev = maxAttemptByStudent.get(att.student_id) ?? 0;
        if (att.attempt_number > prev) maxAttemptByStudent.set(att.student_id, att.attempt_number);
      }

      const nowIso = new Date().toISOString();
      let updatedCount = 0;
      let createdCount = 0;
      const errors: Array<{ row: number; rollNumber: string; error: string }> = [];

      for (let idx = 0; idx < rawRows.length; idx += 1) {
        const parsed = parseAssessmentResultExcelRow(rawRows[idx], defaultTotal, passMarks, sectionsMeta);
        if ('skip' in parsed) continue;
        if (!parsed.ok) {
          errors.push({ row: idx + 2, rollNumber: parsed.rollNumber, error: parsed.error });
          continue;
        }

        const student = studentByRoll.get(parsed.rollNumber.toLowerCase());
        if (!student) {
          errors.push({
            row: idx + 2,
            rollNumber: parsed.rollNumber,
            error: 'Student roll number not found in this college',
          });
          continue;
        }

        const existingRes = resultByStudent.get(student.id);
        if (existingRes) {
          const updatePatch: Record<string, unknown> = {
            total_marks: parsed.totalMarks,
            obtained_marks: parsed.obtainedMarks,
            percentage: parsed.percentage,
            passed: parsed.passed,
            grading_status: 'graded',
            updated_at: nowIso,
          };
          if (parsed.sectionResults) {
            updatePatch.section_results = parsed.sectionResults;
          }
          const { error: upErr } = await supabase
            .from('assessment_results')
            .update(updatePatch)
            .eq('id', existingRes.id)
            .eq('organization_id', orgId);
          if (upErr) {
            errors.push({ row: idx + 2, rollNumber: parsed.rollNumber, error: upErr.message });
          } else {
            updatedCount += 1;
          }
          continue;
        }

        const nextAttemptNo = (maxAttemptByStudent.get(student.id) ?? 0) + 1;
        maxAttemptByStudent.set(student.id, nextAttemptNo);

        const { data: createdAttempt, error: attErr } = await supabase
          .from('exam_attempts')
          .insert({
            organization_id: orgId,
            assessment_id: assessmentId,
            student_id: student.id,
            college_id: collegeId,
            attempt_number: nextAttemptNo,
            status: 'submitted',
            started_at: nowIso,
            server_deadline_at: nowIso,
            submitted_at: nowIso,
            current_section_number: 1,
          })
          .select('id')
          .single();

        if (attErr || !createdAttempt) {
          errors.push({
            row: idx + 2,
            rollNumber: parsed.rollNumber,
            error: attErr?.message || 'Failed to record student attempt',
          });
          continue;
        }

        const { error: insErr } = await supabase.from('assessment_results').insert({
          organization_id: orgId,
          attempt_id: createdAttempt.id,
          assessment_id: assessmentId,
          student_id: student.id,
          college_id: collegeId,
          total_marks: parsed.totalMarks,
          auto_graded_marks: parsed.obtainedMarks,
          manual_graded_marks: 0,
          obtained_marks: parsed.obtainedMarks,
          percentage: parsed.percentage,
          passed: parsed.passed,
          grading_status: 'graded',
          section_results: parsed.sectionResults ?? [],
          published_to_student: false,
          evaluated_at: nowIso,
        });

        if (insErr) {
          errors.push({ row: idx + 2, rollNumber: parsed.rollNumber, error: insErr.message });
        } else {
          createdCount += 1;
        }
      }

      res.json({
        updatedCount,
        createdCount,
        totalProcessed: updatedCount + createdCount,
        errors,
      });
    } catch (err) {
      next(err);
    }
  }
);

// ===========================================================
// SECTION 10: SEPARATE STUDENT RESULT EXCEL UPLOAD MANAGEMENT
// ===========================================================
resultsRouter.get('/uploads', requireRole('admin', 'staff', 'super_host'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = resolveOrganizationId(req);
    const supabase = getSupabaseAdmin();
    let query = supabase
      .from('uploaded_result_batches')
      .select('*, colleges(id, name)')
      .eq('organization_id', orgId)
      .eq('is_archived', false)
      .order('created_at', { ascending: false });
    if (req.query.collegeId) query = query.eq('college_id', String(req.query.collegeId));
    const { data, error } = await query;
    if (error) throw new AppError(error.message, 400);
    res.json({ batches: data ?? [] });
  } catch (err) {
    next(err);
  }
});

resultsRouter.get('/uploads/template', requireRole('admin', 'staff', 'super_host'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = resolveOrganizationId(req);
    const collegeId = req.query.collegeId ? String(req.query.collegeId) : null;
    const supabase = getSupabaseAdmin();

    let templateRows: Array<Record<string, unknown>> = [];

    if (collegeId) {
      const { data: collegeStudents } = await supabase
        .from('students')
        .select('roll_number, student_name, branch_name, section_name')
        .eq('organization_id', orgId)
        .eq('college_id', collegeId)
        .eq('is_archived', false)
        .order('roll_number');

      templateRows = (collegeStudents ?? []).map((s) => ({
        'Roll Number': s.roll_number,
        Name: s.student_name,
        Branch: s.branch_name,
        Section: s.section_name,
        'Total Marks': 100,
        'Student Marks': 85,
        Percentage: 85,
      }));
    }

    if (templateRows.length === 0) {
      templateRows = [
        {
          'Roll Number': '22CS001',
          Name: 'Aarav Sharma',
          Branch: 'Computer Science',
          Section: 'A',
          'Total Marks': 100,
          'Student Marks': 88,
          Percentage: 88,
        },
        {
          'Roll Number': '22CS002',
          Name: 'Diya Patel',
          Branch: 'Computer Science',
          Section: 'B',
          'Total Marks': 100,
          'Student Marks': 92,
          Percentage: 92,
        },
        {
          'Roll Number': '22EC001',
          Name: 'Rohan Verma',
          Branch: 'Electronics & Comm',
          Section: 'A',
          'Total Marks': 100,
          'Student Marks': 76,
          Percentage: 76,
        },
      ];
    }

    const buf = buildExcelBuffer(templateRows, 'Results_Template');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="result_upload_template.xlsx"');
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

resultsRouter.get('/uploads/:batchId', requireRole('admin', 'staff', 'super_host'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = resolveOrganizationId(req);
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('uploaded_results')
      .select('*')
      .eq('batch_id', String(req.params.batchId))
      .eq('organization_id', orgId)
      .eq('is_archived', false)
      .order('roll_number');
    if (error) throw new AppError(error.message, 400);
    res.json({ rows: data ?? [] });
  } catch (err) {
    next(err);
  }
});

resultsRouter.post(
  '/uploads/college/:collegeId',
  requireRole('admin', 'super_host'),
  upload.single('file'),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      if (!req.file) throw new AppError('Excel file is required', 400);
      const orgId = resolveOrganizationId(req);
      const collegeId = String(req.params.collegeId);
      const { subjectName, examDate } = req.body;
      if (!subjectName || !examDate) throw new AppError('subjectName and examDate are required', 400);

      const supabase = getSupabaseAdmin();
      const rawRows = parseExcelBuffer(req.file.buffer);
      if (rawRows.length === 0) throw new AppError('Excel file contains no rows', 400);

      const { data: collegeStudents } = await supabase
        .from('students')
        .select('id, roll_number')
        .eq('college_id', collegeId)
        .eq('organization_id', orgId);
      const rollToStudentId = new Map((collegeStudents ?? []).map((s) => [s.roll_number.toLowerCase(), s.id]));

      const validRows: Array<{
        rollNumber: string;
        name: string;
        branch: string;
        section: string;
        totalMarks: number;
        studentMarks: number;
        percentage: number;
        studentId: string | null;
      }> = [];
      const errors: Array<{ rowNumber: number; rollNumber: string; error: string }> = [];
      const seenRolls = new Set<string>();

      rawRows.forEach((raw, idx) => {
        const rollNumber = raw['Roll Number'] || raw['roll_number'] || '';
        const name = raw['Name'] || raw['Student Name'] || '';
        const branch = raw['Branch'] || '';
        const section = raw['Section'] || '';
        const totalMarks = Number(raw['Total Marks'] || raw['total_marks'] || 0);
        const studentMarks = Number(raw['Student Marks'] || raw['student_marks'] || 0);
        const rawPct = String(raw['Percentage'] || raw['percentage'] || '').replace('%', '').trim();
        const percentage = rawPct ? Number(rawPct) : totalMarks > 0 ? Number(((studentMarks / totalMarks) * 100).toFixed(2)) : -1;

        const rowErrors: string[] = [];
        if (!rollNumber) rowErrors.push('Missing Roll Number');
        if (!name) rowErrors.push('Missing Name');
        if (!Number.isFinite(totalMarks) || totalMarks <= 0) rowErrors.push('Invalid Total Marks');
        if (!Number.isFinite(studentMarks) || studentMarks < 0 || studentMarks > totalMarks) {
          rowErrors.push('Student Marks must be between 0 and Total Marks');
        }
        if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100) {
          rowErrors.push('Percentage must be between 0 and 100');
        }
        if (seenRolls.has(rollNumber.toLowerCase())) {
          rowErrors.push('Duplicate Roll Number in uploaded file');
        }
        seenRolls.add(rollNumber.toLowerCase());

        if (rowErrors.length > 0) {
          errors.push({ rowNumber: idx + 2, rollNumber, error: rowErrors.join('; ') });
        } else {
          validRows.push({
            rollNumber,
            name,
            branch,
            section,
            totalMarks,
            studentMarks,
            percentage,
            studentId: rollToStudentId.get(rollNumber.toLowerCase()) ?? null,
          });
        }
      });

      if (validRows.length === 0) {
        res.status(400).json({ error: 'All rows failed validation', errors });
        return;
      }

      const maxTotalMarks = validRows[0].totalMarks;
      const { data: batch, error: batchErr } = await supabase
        .from('uploaded_result_batches')
        .insert({
          organization_id: orgId,
          college_id: collegeId,
          subject_name: String(subjectName).trim(),
          exam_date: String(examDate),
          total_marks: maxTotalMarks,
          student_count: validRows.length,
          uploaded_by: req.user!.id,
        })
        .select('*')
        .single();
      if (batchErr || !batch) throw new AppError(batchErr?.message || 'Failed to create result batch', 400);

      let importedCount = 0;
      for (const row of validRows) {
        const { error: rowErr } = await supabase.from('uploaded_results').insert({
          organization_id: orgId,
          batch_id: batch.id,
          college_id: collegeId,
          student_id: row.studentId,
          roll_number: row.rollNumber,
          student_name: row.name,
          branch_name: row.branch,
          section_name: row.section,
          subject_name: String(subjectName).trim(),
          exam_date: String(examDate),
          total_marks: row.totalMarks,
          student_marks: row.studentMarks,
          percentage: row.percentage,
          result_status: row.percentage >= 40 ? 'Pass' : 'Fail',
        });
        if (rowErr) {
          errors.push({ rowNumber: 0, rollNumber: row.rollNumber, error: rowErr.message });
        } else {
          importedCount++;
        }
      }

      await supabase.from('uploaded_result_batches').update({ student_count: importedCount }).eq('id', batch.id);

      await supabase.from('announcements').insert({
        organization_id: orgId,
        college_id: collegeId,
        title: 'Result Published',
        message: `${subjectName} results for ${examDate} have been published.`,
        announcement_type: 'result_published',
        target_route: '/student/results',
        created_by: req.user!.id,
      });

      res.status(201).json({ batch, importedCount, errors });
    } catch (err) {
      next(err);
    }
  }
);

resultsRouter.get('/uploads/:batchId/export', requireRole('admin', 'staff', 'super_host'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = resolveOrganizationId(req);
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from('uploaded_results')
      .select('*')
      .eq('batch_id', String(req.params.batchId))
      .eq('organization_id', orgId)
      .eq('is_archived', false);
    if (error) throw new AppError(error.message, 400);
    const rows = (data ?? []).map((r) => ({
      'Roll Number': r.roll_number,
      Name: r.student_name,
      Branch: r.branch_name,
      Section: r.section_name,
      Subject: r.subject_name,
      'Exam Date': r.exam_date,
      'Total Marks': r.total_marks,
      'Student Marks': r.student_marks,
      Percentage: r.percentage,
      Status: r.result_status,
    }));
    const buf = buildExcelBuffer(rows, 'Uploaded_Results');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="uploaded_results_${req.params.batchId}.xlsx"`);
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

resultsRouter.delete('/uploads/:batchId', requireRole('admin', 'super_host'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = resolveOrganizationId(req);
    const supabase = getSupabaseAdmin();
    const batchId = String(req.params.batchId);
    await Promise.all([
      supabase.from('uploaded_result_batches').update({ is_archived: true }).eq('id', batchId).eq('organization_id', orgId),
      supabase.from('uploaded_results').update({ is_archived: true }).eq('batch_id', batchId).eq('organization_id', orgId),
    ]);
    res.json({ archived: true });
  } catch (err) {
    next(err);
  }
});

// ===========================================================
// STUDENT PORTAL: RESULTS SUMMARY & AUTHORIZED TOPPERS
// ===========================================================
resultsRouter.get('/student/summary', requireRole('student'), async (req: AuthenticatedRequest, res, next) => {
  try {
    const supabase = getSupabaseAdmin();
    const { data: student } = await supabase
      .from('students')
      .select('id, organization_id, college_id')
      .eq('user_id', req.user!.id)
      .single();
    if (!student) throw new AppError('Student not found', 404);

    const [examResultsRes, uploadedRes] = await Promise.all([
      supabase
        .from('assessment_results')
        .select('*, assessments(id, title, subject_name, exam_date, allow_review_after_submit, show_correct_answers_after_submit)')
        .eq('student_id', student.id)
        .eq('published_to_student', true)
        .order('evaluated_at', { ascending: false }),
      supabase
        .from('uploaded_results')
        .select('*')
        .eq('student_id', student.id)
        .eq('is_archived', false)
        .order('exam_date', { ascending: false }),
    ]);

    const onlineExamItems = await Promise.all(
      (examResultsRes.data ?? []).map(async (r) => {
        let sectionResults = Array.isArray(r.section_results) ? r.section_results : [];
        if (sectionResults.length === 0 && r.attempt_id && r.assessment_id) {
          sectionResults = await fetchSectionResultsForAttempt(r.attempt_id, r.assessment_id);
          if (sectionResults.length > 0) {
            await supabase
              .from('assessment_results')
              .update({ section_results: sectionResults })
              .eq('id', r.id);
          }
        }
        return {
          id: r.id,
          source: 'online_exam' as const,
          attemptId: r.attempt_id,
          subject: r.assessments?.subject_name ?? 'Exam',
          examName: r.assessments?.title ?? 'Assessment',
          examDate: r.assessments?.exam_date || r.evaluated_at.slice(0, 10),
          totalMarks: Number(r.total_marks),
          studentMarks: Number(r.obtained_marks),
          percentage: Number(r.percentage),
          status: r.passed ? 'Pass' : 'Fail',
          canReview: Boolean(r.assessments?.allow_review_after_submit),
          sectionResults,
        };
      })
    );

    const combined = [
      ...onlineExamItems,
      ...(uploadedRes.data ?? []).map((u) => ({
        id: u.id,
        source: 'uploaded_sheet' as const,
        attemptId: null,
        subject: u.subject_name,
        examName: `${u.subject_name} Evaluation`,
        examDate: u.exam_date,
        totalMarks: Number(u.total_marks),
        studentMarks: Number(u.student_marks),
        percentage: Number(u.percentage),
        status: u.result_status,
        canReview: false,
        sectionResults: [],
      })),
    ];

    const totalExams = combined.length;
    const avgPct = totalExams > 0 ? Number((combined.reduce((a, b) => a + b.percentage, 0) / totalExams).toFixed(2)) : 0;
    const highestPct = totalExams > 0 ? Math.max(...combined.map((c) => c.percentage)) : 0;

    // Subject-wise performance aggregation
    const subjectMap = new Map<string, { subject: string; total: number; sumPct: number }>();
    for (const item of combined) {
      const cur = subjectMap.get(item.subject) ?? { subject: item.subject, total: 0, sumPct: 0 };
      cur.total += 1;
      cur.sumPct += item.percentage;
      subjectMap.set(item.subject, cur);
    }

    res.json({
      analytics: {
        overallPercentage: avgPct,
        totalExams,
        completedExams: totalExams,
        averageScore: avgPct,
        highestScore: highestPct,
      },
      subjectPerformance: Array.from(subjectMap.values()).map((s) => ({
        subject: s.subject,
        examsCount: s.total,
        averagePercentage: Number((s.sumPct / s.total).toFixed(2)),
      })),
      results: combined,
    });
  } catch (err) {
    next(err);
  }
});

resultsRouter.get('/student/toppers', async (req: AuthenticatedRequest, res, next) => {
  try {
    const orgId = resolveOrganizationId(req);
    const supabase = getSupabaseAdmin();

    const { data: lbSettings } = await supabase
      .from('leaderboard_settings')
      .select('*')
      .eq('organization_id', orgId)
      .maybeSingle();

    if (lbSettings && !lbSettings.is_public_leaderboard_enabled) {
      res.json({ enabled: false, toppers: [] });
      return;
    }

    const limit = lbSettings?.top_count ?? 10;
    const { data: results } = await supabase
      .from('assessment_results')
      .select('percentage, students!inner(student_name, roll_number), colleges!inner(name)')
      .eq('organization_id', orgId)
      .eq('published_to_student', true)
      .order('percentage', { ascending: false })
      .limit(limit);

    const toppers = (results ?? []).map((r, idx) => ({
      rank: idx + 1,
      studentName: (r.students as unknown as { student_name: string }).student_name,
      rollNumber: (r.students as unknown as { roll_number: string }).roll_number,
      collegeName: lbSettings?.show_college_name === false ? 'Hidden' : (r.colleges as unknown as { name: string }).name,
      percentage: Number(r.percentage),
    }));

    res.json({ enabled: true, toppers });
  } catch (err) {
    next(err);
  }
});
