import { getSupabaseAdmin } from '../config/supabase.js';
import { AppError } from '../middleware/errorHandler.js';
import { getServerLbConfig } from '../infrastructure/serverControl.service.js';
import { enqueueJob, QUEUE_NAMES } from '../workers/queue.js';
import { runCodeInIsolatedSandbox, type TestCase } from './codeSandbox.js';

export function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function evaluateObjectiveAnswer(
  question: {
    assessment_kind: 'general' | 'technical';
    general_type?: string | null;
    technical_type?: string | null;
    correct_answer?: unknown;
    requires_manual_grading?: boolean;
    question_options?: Array<{ option_key: string; option_text: string; is_correct: boolean; match_pair_text?: string | null }>;
  },
  answerPayload: Record<string, unknown>,
  marks: number,
  negativeMarks: number
): { autoEvaluated: boolean; isCorrect: boolean | null; marksAwarded: number } {
  if (question.requires_manual_grading) {
    return { autoEvaluated: false, isCorrect: null, marksAwarded: 0 };
  }

  const qType = question.general_type || question.technical_type || '';
  const options = question.question_options ?? [];
  const correctObj = (question.correct_answer ?? {}) as Record<string, unknown>;

  if (['multiple_choice', 'true_false', 'tech_multiple_choice'].includes(qType)) {
    const selected = String(answerPayload.selectedKey ?? '').trim();
    if (!selected) return { autoEvaluated: true, isCorrect: false, marksAwarded: 0 };
    const correctOpt = options.find((o) => o.is_correct)?.option_key ?? String(correctObj.selectedKey ?? '');
    const isCorrect = selected === correctOpt;
    return {
      autoEvaluated: true,
      isCorrect,
      marksAwarded: isCorrect ? marks : -negativeMarks,
    };
  }

  if (['multiple_select', 'tech_multiple_select'].includes(qType)) {
    const selectedKeys = Array.isArray(answerPayload.selectedKeys)
      ? answerPayload.selectedKeys.map(String).sort()
      : [];
    if (selectedKeys.length === 0) return { autoEvaluated: true, isCorrect: false, marksAwarded: 0 };
    const correctKeys = (
      options.some((o) => o.is_correct)
        ? options.filter((o) => o.is_correct).map((o) => o.option_key)
        : Array.isArray(correctObj.selectedKeys)
          ? correctObj.selectedKeys.map(String)
          : []
    ).sort();
    const isCorrect =
      selectedKeys.length === correctKeys.length &&
      selectedKeys.every((k, idx) => k === correctKeys[idx]);
    return {
      autoEvaluated: true,
      isCorrect,
      marksAwarded: isCorrect ? marks : -negativeMarks,
    };
  }

  if (['fill_in_blank', 'calculation', 'tech_calculation', 'code_tracing', 'command_line'].includes(qType)) {
    const userText = String(answerPayload.text ?? '').trim().toLowerCase();
    if (!userText) return { autoEvaluated: true, isCorrect: false, marksAwarded: 0 };
    const accepted = Array.isArray(correctObj.acceptedAnswers)
      ? correctObj.acceptedAnswers.map((v) => String(v).trim().toLowerCase())
      : [String(correctObj.text ?? '').trim().toLowerCase()].filter(Boolean);
    if (accepted.length === 0) {
      return { autoEvaluated: false, isCorrect: null, marksAwarded: 0 };
    }
    const isCorrect = accepted.includes(userText);
    return {
      autoEvaluated: true,
      isCorrect,
      marksAwarded: isCorrect ? marks : -negativeMarks,
    };
  }

  if (qType === 'ordering') {
    const userOrder = Array.isArray(answerPayload.orderedKeys) ? answerPayload.orderedKeys.map(String) : [];
    const expectedOrder = Array.isArray(correctObj.orderedKeys) ? correctObj.orderedKeys.map(String) : [];
    if (userOrder.length === 0) return { autoEvaluated: true, isCorrect: false, marksAwarded: 0 };
    if (expectedOrder.length === 0) return { autoEvaluated: false, isCorrect: null, marksAwarded: 0 };
    const isCorrect =
      userOrder.length === expectedOrder.length && userOrder.every((k, i) => k === expectedOrder[i]);
    return {
      autoEvaluated: true,
      isCorrect,
      marksAwarded: isCorrect ? marks : -negativeMarks,
    };
  }

  if (qType === 'matching') {
    const userPairs = (answerPayload.pairs ?? {}) as Record<string, string>;
    if (Object.keys(userPairs).length === 0) return { autoEvaluated: true, isCorrect: false, marksAwarded: 0 };
    const expectedPairs = (correctObj.pairs ?? {}) as Record<string, string>;
    const expectedKeys = Object.keys(expectedPairs);
    if (expectedKeys.length === 0) return { autoEvaluated: false, isCorrect: null, marksAwarded: 0 };
    const isCorrect = expectedKeys.every((k) => String(userPairs[k] ?? '').trim() === String(expectedPairs[k]).trim());
    return {
      autoEvaluated: true,
      isCorrect,
      marksAwarded: isCorrect ? marks : -negativeMarks,
    };
  }

  return { autoEvaluated: false, isCorrect: null, marksAwarded: 0 };
}

export async function getStudentExamsCatalog(userId: string) {
  const supabase = getSupabaseAdmin();
  const { data: student, error: stErr } = await supabase
    .from('students')
    .select('*')
    .eq('user_id', userId)
    .eq('is_archived', false)
    .single();

  if (stErr || !student) throw new AppError('Student record not found', 404);

  const { data: assignments } = await supabase
    .from('exam_assignments')
    .select('*')
    .eq('organization_id', student.organization_id)
    .eq('college_id', student.college_id);

  const eligibleAssignments = (assignments ?? []).filter((a) => {
    const bOk = a.branch_names.length === 0 || a.branch_names.includes(student.branch_name);
    const sOk = a.section_names.length === 0 || a.section_names.includes(student.section_name);
    const yOk = a.pass_out_years.length === 0 || a.pass_out_years.includes(student.pass_out_year);
    const iOk = a.student_ids.length === 0 || a.student_ids.includes(student.id);
    return bOk && sOk && yOk && iOk;
  });

  const assessmentIds = eligibleAssignments.map((a) => a.assessment_id);
  if (assessmentIds.length === 0) {
    return { student, exams: [] };
  }

  const [assessmentsRes, attemptsRes, resultsRes, questionCountsRes] = await Promise.all([
    supabase
      .from('assessments')
      .select('*')
      .in('id', assessmentIds)
      .eq('status', 'published')
      .order('opening_at', { ascending: true }),
    supabase
      .from('exam_attempts')
      .select('*')
      .eq('student_id', student.id)
      .in('assessment_id', assessmentIds)
      .order('attempt_number', { ascending: false }),
    supabase
      .from('assessment_results')
      .select('*')
      .eq('student_id', student.id)
      .in('assessment_id', assessmentIds),
    supabase.from('assessment_questions').select('assessment_id').in('assessment_id', assessmentIds),
  ]);

  const countMap = new Map<string, number>();
  for (const q of questionCountsRes.data ?? []) {
    countMap.set(q.assessment_id, (countMap.get(q.assessment_id) ?? 0) + 1);
  }

  const assignmentByAssessment = new Map(eligibleAssignments.map((a) => [a.assessment_id, a]));
  const now = Date.now();
  const exams = (assessmentsRes.data ?? []).map((exam) => {
    const assignment = assignmentByAssessment.get(exam.id);
    const effectiveOpeningAt = assignment?.opening_at ?? exam.opening_at;
    const effectiveClosingAt = assignment?.closing_at ?? exam.closing_at;

    const examAttempts = (attemptsRes.data ?? []).filter((att) => att.assessment_id === exam.id);
    const activeAttempt = examAttempts.find((att) => att.status === 'in_progress') ?? null;
    const rawResult = (resultsRes.data ?? []).find((r) => r.assessment_id === exam.id) ?? null;
    const latestResult = rawResult && rawResult.published_to_student ? rawResult : null;
    const pendingResultAcceptance = Boolean(rawResult && !rawResult.published_to_student);

    const openMs = new Date(effectiveOpeningAt).getTime();
    const closeMs = new Date(effectiveClosingAt).getTime();
    let windowState: 'live' | 'upcoming' | 'completed' = 'upcoming';
    if (now >= openMs && now <= closeMs) {
      windowState = 'live';
    } else if (now > closeMs || (examAttempts.length >= exam.max_attempts && !activeAttempt)) {
      windowState = 'completed';
    }

    return {
      ...exam,
      opening_at: effectiveOpeningAt,
      closing_at: effectiveClosingAt,
      totalQuestions: countMap.get(exam.id) ?? 0,
      attemptsUsed: examAttempts.length,
      activeAttemptId: activeAttempt?.id ?? null,
      latestResult,
      pendingResultAcceptance,
      windowState,
    };
  });

  // Sort Live exams first
  const rank: Record<'live' | 'upcoming' | 'completed', number> = { live: 0, upcoming: 1, completed: 2 };
  exams.sort(
    (a: { windowState: 'live' | 'upcoming' | 'completed' }, b: { windowState: 'live' | 'upcoming' | 'completed' }) =>
      rank[a.windowState] - rank[b.windowState]
  );

  return { student, exams };
}

export async function startOrResumeAttempt(userId: string, assessmentId: string) {
  const supabase = getSupabaseAdmin();
  const { student, exams } = await getStudentExamsCatalog(userId);
  const eligible = exams.find((e) => e.id === assessmentId);
  if (!eligible) throw new AppError('You are not authorized to access this examination', 403);

  const now = new Date();
  if (now < new Date(eligible.opening_at)) {
    throw new AppError('Examination has not opened yet', 403);
  }

  // Check if an in_progress attempt already exists
  const { data: existingAttempts } = await supabase
    .from('exam_attempts')
    .select('*')
    .eq('assessment_id', assessmentId)
    .eq('student_id', student.id)
    .order('attempt_number', { ascending: false });

  let attempt = (existingAttempts ?? []).find((a) => a.status === 'in_progress') ?? null;

  if (attempt) {
    // If deadline passed while disconnected, auto-submit immediately
    if (new Date(attempt.server_deadline_at) <= now) {
      await finalizeExamAttempt(attempt.id, 'auto_timer');
      throw new AppError('Examination time expired and your saved answers were auto-submitted.', 409);
    }
  } else {
    const lbConfig = await getServerLbConfig();
    if (lbConfig.trafficControl.pauseNewExamStarts) {
      throw new AppError(
        'New examination starts are temporarily paused by platform operations. Existing exams continue normally.',
        503
      );
    }

    if (now > new Date(eligible.closing_at)) {
      throw new AppError('Examination window is closed', 403);
    }

    const [{ data: assignment }, { data: accommodation }] = await Promise.all([
      supabase
        .from('exam_assignments')
        .select('extra_time_minutes, additional_attempts')
        .eq('assessment_id', assessmentId)
        .eq('college_id', student.college_id)
        .maybeSingle(),
      supabase
        .from('exam_accommodations')
        .select('extra_time_minutes, additional_attempts')
        .eq('assessment_id', assessmentId)
        .eq('student_id', student.id)
        .maybeSingle(),
    ]);

    const maxAllowed =
      eligible.max_attempts +
      (assignment?.additional_attempts ?? 0) +
      (accommodation?.additional_attempts ?? 0);

    if ((existingAttempts ?? []).length >= maxAllowed) {
      throw new AppError(`Maximum attempts (${maxAllowed}) reached for this examination`, 403);
    }

    const extraMinutes = (assignment?.extra_time_minutes ?? 0) + (accommodation?.extra_time_minutes ?? 0);
    const totalMinutes = eligible.total_duration_minutes + extraMinutes;
    const durationDeadline = new Date(now.getTime() + totalMinutes * 60 * 1000);
    const closingDeadline = new Date(eligible.closing_at);
    const serverDeadline = durationDeadline < closingDeadline ? durationDeadline : closingDeadline;

    const nextAttemptNo = (existingAttempts?.[0]?.attempt_number ?? 0) + 1;

    const { data: createdAttempt, error: attErr } = await supabase
      .from('exam_attempts')
      .insert({
        organization_id: student.organization_id,
        assessment_id: assessmentId,
        student_id: student.id,
        college_id: student.college_id,
        attempt_number: nextAttemptNo,
        status: 'in_progress',
        started_at: now.toISOString(),
        server_deadline_at: serverDeadline.toISOString(),
        current_section_number: 1,
      })
      .select('*')
      .single();

    if (attErr || !createdAttempt) throw new AppError(attErr?.message || 'Failed to start attempt', 400);
    attempt = createdAttempt;

    // Schedule auto-submit fallback job in BullMQ if Redis is active
    const delayMs = Math.max(1000, serverDeadline.getTime() - now.getTime() + 2000);
    await enqueueJob(QUEUE_NAMES.EXAM_AUTO_SUBMIT, 'auto-submit', { attemptId: attempt.id }, delayMs).catch(() => false);
  }

  // Load sections, questions (sanitized!), attempt section state, saved answers, review flags, org settings
  const [sectionsRes, aqRes, attemptSectionsRes, answersRes, flagsRes, orgSettingsRes] = await Promise.all([
    supabase.from('assessment_sections').select('*').eq('assessment_id', assessmentId).order('section_number'),
    supabase
      .from('assessment_questions')
      .select('*, question_bank(id, assessment_kind, general_type, technical_type, question_text, question_image_url, formula_latex, marks, negative_marks, individual_timer_seconds, programming_language, starter_code, sample_test_cases, execution_timeout_ms, max_submission_bytes, diagram_labels, question_options(id, option_key, option_text, option_image_url, formula_latex, match_pair_text, sort_order))')
      .eq('assessment_id', assessmentId)
      .order('sort_order'),
    supabase.from('exam_attempt_sections').select('*').eq('attempt_id', attempt.id),
    supabase.from('student_exam_answers').select('*').eq('attempt_id', attempt.id),
    supabase.from('exam_review_flags').select('*').eq('attempt_id', attempt.id),
    supabase.from('organization_settings').select('*').eq('organization_id', student.organization_id).maybeSingle(),
  ]);

  const sections = sectionsRes.data ?? [];
  let attemptSections = attemptSectionsRes.data ?? [];
  if (attemptSections.length === 0 && sections.length > 0) {
    const firstSec = sections[0];
    const firstDeadline = firstSec.section_timer_minutes
      ? new Date(Date.now() + firstSec.section_timer_minutes * 60 * 1000).toISOString()
      : null;

    const toInsert = sections.map((sec, idx) => ({
      organization_id: student.organization_id,
      attempt_id: attempt!.id,
      section_id: sec.id,
      section_number: sec.section_number,
      started_at: idx === 0 ? now.toISOString() : null,
      section_deadline_at: idx === 0 ? firstDeadline : null,
      is_locked: false,
    }));
    const { data: inserted } = await supabase.from('exam_attempt_sections').insert(toInsert).select('*');
    attemptSections = inserted ?? [];
  }

  // Apply shuffle if configured
  const rawQuestions = aqRes.data ?? [];
  const questions = eligible.shuffle_questions ? shuffleArray(rawQuestions) : rawQuestions;

  return {
    assessment: {
      id: eligible.id,
      title: eligible.title,
      assessment_kind: eligible.assessment_kind,
      subject_name: eligible.subject_name,
      instructions: eligible.instructions,
      total_duration_minutes: eligible.total_duration_minutes,
      total_marks: eligible.total_marks,
      pass_marks: eligible.pass_marks,
      negative_marking_enabled: eligible.negative_marking_enabled,
      auto_submit: eligible.auto_submit,
      open_in_new_tab: eligible.open_in_new_tab,
    },
    attempt,
    sections,
    attemptSections,
    questions,
    savedAnswers: answersRes.data ?? [],
    reviewFlags: flagsRes.data ?? [],
    proctoringNotice: {
      tabSwitchMonitoringEnabled: orgSettingsRes.data?.enable_tab_switch_monitoring ?? true,
      maxWarnings: orgSettingsRes.data?.max_tab_switch_warnings ?? 3,
      message:
        'Tab-switch monitoring is active for this assessment. Please stay in the exam window; switching tabs is logged for review.',
    },
  };
}

export async function autosaveStudentAnswer(params: {
  userId: string;
  attemptId: string;
  assessmentQuestionId: string;
  answerPayload: Record<string, unknown>;
  codeSubmission?: string;
  codeLanguage?: string;
  isCleared?: boolean;
  isMarkedForReview?: boolean;
  clientSequence: number;
  clientSavedAt?: string;
}) {
  const supabase = getSupabaseAdmin();

  const { data: student } = await supabase.from('students').select('id').eq('user_id', params.userId).single();
  if (!student) throw new AppError('Student not found', 404);

  const { data: attempt } = await supabase
    .from('exam_attempts')
    .select('*')
    .eq('id', params.attemptId)
    .eq('student_id', student.id)
    .single();
  if (!attempt) throw new AppError('Exam attempt not found', 404);

  if (attempt.status !== 'in_progress') {
    throw new AppError('Attempt is already closed', 409);
  }

  // Allow 15s grace window for offline queue packets created before server deadline
  const graceMs = 15000;
  const deadlineMs = new Date(attempt.server_deadline_at).getTime();
  if (Date.now() > deadlineMs + graceMs) {
    await finalizeExamAttempt(attempt.id, 'auto_timer');
    throw new AppError('Official exam deadline has passed; attempt auto-submitted.', 409);
  }

  const { data: aq } = await supabase
    .from('assessment_questions')
    .select('id, section_id, question_id')
    .eq('id', params.assessmentQuestionId)
    .single();
  if (!aq) throw new AppError('Question not found', 404);

  // Check if section is locked
  const { data: attemptSection } = await supabase
    .from('exam_attempt_sections')
    .select('is_locked')
    .eq('attempt_id', attempt.id)
    .eq('section_id', aq.section_id)
    .maybeSingle();

  if (attemptSection?.is_locked) {
    throw new AppError('This section is locked and can no longer be modified.', 403);
  }

  // Prevent stale out-of-order retry from overwriting newer confirmed answer
  const { data: existingAnswer } = await supabase
    .from('student_exam_answers')
    .select('client_sequence')
    .eq('attempt_id', attempt.id)
    .eq('assessment_question_id', aq.id)
    .maybeSingle();

  if (existingAnswer && existingAnswer.client_sequence > params.clientSequence) {
    return { saved: true, deduplicated: true, serverSavedAt: new Date().toISOString() };
  }

  const nowIso = new Date().toISOString();
  const { error: upsertErr } = await supabase.from('student_exam_answers').upsert(
    {
      organization_id: attempt.organization_id,
      attempt_id: attempt.id,
      assessment_question_id: aq.id,
      question_id: aq.question_id,
      student_id: student.id,
      answer_payload: params.answerPayload ?? {},
      code_submission: params.codeSubmission ?? null,
      code_language: params.codeLanguage ?? null,
      is_cleared: Boolean(params.isCleared),
      client_sequence: params.clientSequence,
      client_saved_at: params.clientSavedAt ?? nowIso,
      server_saved_at: nowIso,
    },
    { onConflict: 'attempt_id,assessment_question_id' }
  );
  if (upsertErr) throw new AppError(upsertErr.message, 400);

  if (typeof params.isMarkedForReview === 'boolean') {
    await supabase.from('exam_review_flags').upsert(
      {
        organization_id: attempt.organization_id,
        attempt_id: attempt.id,
        assessment_question_id: aq.id,
        is_marked_for_review: params.isMarkedForReview,
        updated_at: nowIso,
      },
      { onConflict: 'attempt_id,assessment_question_id' }
    );
  }

  await supabase.from('exam_attempts').update({ last_heartbeat_at: nowIso }).eq('id', attempt.id);
  return { saved: true, deduplicated: false, serverSavedAt: nowIso };
}

export interface SectionSubmissionSummaryRow {
  sectionId: string;
  sectionNumber: number;
  sectionName: string;
  totalQuestions: number;
  attemptedQuestions: number;
  unattemptedQuestions: number;
}

export interface SectionSubmissionSummary {
  rows: SectionSubmissionSummaryRow[];
  totals: {
    totalQuestions: number;
    attemptedQuestions: number;
    unattemptedQuestions: number;
  };
}

export function isStudentAnswerAttempted(answer?: {
  is_cleared?: boolean | null;
  code_submission?: string | null;
  answer_payload?: Record<string, unknown> | null;
} | null): boolean {
  if (!answer || answer.is_cleared) return false;
  if (typeof answer.code_submission === 'string' && answer.code_submission.trim().length > 0) {
    return true;
  }
  const payload = answer.answer_payload;
  if (!payload || typeof payload !== 'object') return false;

  if (typeof payload.selectedKey === 'string' && payload.selectedKey.trim().length > 0) {
    return true;
  }
  if (Array.isArray(payload.selectedKeys) && payload.selectedKeys.length > 0) {
    return true;
  }
  if (typeof payload.text === 'string' && payload.text.trim().length > 0) {
    return true;
  }
  if (Array.isArray(payload.orderedKeys) && payload.orderedKeys.length > 0) {
    return true;
  }
  if (Array.isArray(payload.pairs) && payload.pairs.length > 0) {
    return true;
  }
  if (payload.pairs && typeof payload.pairs === 'object' && Object.keys(payload.pairs).length > 0) {
    return true;
  }
  return false;
}

export interface SectionResultItem extends SectionSubmissionSummaryRow {
  maxMarks: number;
  obtainedMarks: number;
  percentage: number;
}

/**
 * Computes section-wise question counts, obtained marks, max marks, and percentages.
 */
export function computeSectionWiseResults(
  sections: Array<{ id: string; section_number: number; section_name: string; section_marks?: number | null }>,
  questions: Array<{
    id: string;
    section_id?: string | null;
    marks_override?: number | null;
    question_bank?: { marks?: number | null } | null;
  }>,
  answers: Array<{
    assessment_question_id: string;
    is_cleared?: boolean | null;
    code_submission?: string | null;
    answer_payload?: Record<string, unknown> | null;
    marks_awarded?: number | null;
  }>
): SectionResultItem[] {
  const answerByQuestionId = new Map(answers.map((a) => [a.assessment_question_id, a]));
  const sortedSections = [...sections].sort((a, b) => a.section_number - b.section_number);
  const bucketMap = new Map<
    string,
    { total: number; attempted: number; maxMarks: number; obtainedMarks: number }
  >();

  for (const s of sortedSections) {
    bucketMap.set(s.id, { total: 0, attempted: 0, maxMarks: 0, obtainedMarks: 0 });
  }

  let unassigned = { total: 0, attempted: 0, maxMarks: 0, obtainedMarks: 0 };

  for (const q of questions) {
    const ans = answerByQuestionId.get(q.id);
    const attempted = isStudentAnswerAttempted(ans);
    const qMaxMarks = Number(q.marks_override ?? q.question_bank?.marks ?? 0);
    const qAwarded = !ans || ans.is_cleared ? 0 : Number(ans.marks_awarded ?? 0);
    const target = (q.section_id ? bucketMap.get(q.section_id) : undefined) ?? unassigned;
    target.total += 1;
    if (attempted) target.attempted += 1;
    target.maxMarks += qMaxMarks;
    target.obtainedMarks += qAwarded;
  }

  const toItem = (
    sectionId: string,
    sectionNumber: number,
    sectionName: string,
    b: { total: number; attempted: number; maxMarks: number; obtainedMarks: number },
    fallbackSectionMarks?: number | null
  ): SectionResultItem => {
    const resolvedMax = Number((b.maxMarks > 0 ? b.maxMarks : fallbackSectionMarks ?? 0).toFixed(2));
    const resolvedObtained = Math.max(0, Number(b.obtainedMarks.toFixed(2)));
    const percentage = resolvedMax > 0 ? Math.min(100, Number(((resolvedObtained / resolvedMax) * 100).toFixed(2))) : 0;
    return {
      sectionId,
      sectionNumber,
      sectionName,
      totalQuestions: b.total,
      attemptedQuestions: b.attempted,
      unattemptedQuestions: Math.max(0, b.total - b.attempted),
      maxMarks: resolvedMax,
      obtainedMarks: resolvedObtained,
      percentage,
    };
  };

  const rows: SectionResultItem[] = sortedSections.map((s) =>
    toItem(s.id, s.section_number, s.section_name, bucketMap.get(s.id)!, s.section_marks)
  );

  if (unassigned.total > 0) {
    rows.push(toItem('unassigned', rows.length + 1, 'General', unassigned));
  }

  return rows;
}

/**
 * Computes section-wise question counts (total, attempted, unattempted) and overall totals.
 */
export function computeSectionSubmissionSummary(
  sections: Array<{ id: string; section_number: number; section_name: string }>,
  questions: Array<{ id: string; section_id?: string | null }>,
  answers: Array<{
    assessment_question_id: string;
    is_cleared?: boolean | null;
    code_submission?: string | null;
    answer_payload?: Record<string, unknown> | null;
  }>
): SectionSubmissionSummary {
  const rows: SectionSubmissionSummaryRow[] = computeSectionWiseResults(sections, questions, answers).map(
    ({ sectionId, sectionNumber, sectionName, totalQuestions, attemptedQuestions, unattemptedQuestions }) => ({
      sectionId,
      sectionNumber,
      sectionName,
      totalQuestions,
      attemptedQuestions,
      unattemptedQuestions,
    })
  );

  const totals = rows.reduce(
    (acc, row) => ({
      totalQuestions: acc.totalQuestions + row.totalQuestions,
      attemptedQuestions: acc.attemptedQuestions + row.attemptedQuestions,
      unattemptedQuestions: acc.unattemptedQuestions + row.unattemptedQuestions,
    }),
    { totalQuestions: 0, attemptedQuestions: 0, unattemptedQuestions: 0 }
  );

  return { rows, totals };
}

export async function fetchSectionResultsForAttempt(
  attemptId: string,
  assessmentId: string
): Promise<SectionResultItem[]> {
  const supabase = getSupabaseAdmin();
  const [secRes, aqRes, ansRes] = await Promise.all([
    supabase
      .from('assessment_sections')
      .select('id, section_number, section_name, section_marks')
      .eq('assessment_id', assessmentId),
    supabase
      .from('assessment_questions')
      .select('id, section_id, marks_override, question_bank(marks)')
      .eq('assessment_id', assessmentId),
    supabase
      .from('student_exam_answers')
      .select('assessment_question_id, is_cleared, code_submission, answer_payload, marks_awarded')
      .eq('attempt_id', attemptId),
  ]);
  const rawQuestions = (aqRes.data ?? []) as Array<{
    id: string;
    section_id?: string | null;
    marks_override?: number | null;
    question_bank?: { marks?: number | null } | Array<{ marks?: number | null }> | null;
  }>;
  const normalizedQuestions = rawQuestions.map((q) => ({
    id: q.id,
    section_id: q.section_id,
    marks_override: q.marks_override,
    question_bank: Array.isArray(q.question_bank) ? q.question_bank[0] ?? null : q.question_bank ?? null,
  }));
  return computeSectionWiseResults(secRes.data ?? [], normalizedQuestions, ansRes.data ?? []);
}

async function fetchSectionSummaryForAttempt(attemptId: string, assessmentId: string): Promise<SectionSubmissionSummary> {
  const items = await fetchSectionResultsForAttempt(attemptId, assessmentId);
  const rows: SectionSubmissionSummaryRow[] = items.map(
    ({ sectionId, sectionNumber, sectionName, totalQuestions, attemptedQuestions, unattemptedQuestions }) => ({
      sectionId,
      sectionNumber,
      sectionName,
      totalQuestions,
      attemptedQuestions,
      unattemptedQuestions,
    })
  );
  const totals = rows.reduce(
    (acc, row) => ({
      totalQuestions: acc.totalQuestions + row.totalQuestions,
      attemptedQuestions: acc.attemptedQuestions + row.attemptedQuestions,
      unattemptedQuestions: acc.unattemptedQuestions + row.unattemptedQuestions,
    }),
    { totalQuestions: 0, attemptedQuestions: 0, unattemptedQuestions: 0 }
  );
  return { rows, totals };
}

export async function finalizeExamAttempt(
  attemptId: string,
  submissionMode: 'manual' | 'auto_timer' | 'auto_section' | 'admin_force',
  idempotencyKey?: string
) {
  const supabase = getSupabaseAdmin();

  const { data: attempt } = await supabase
    .from('exam_attempts')
    .select('*')
    .eq('id', attemptId)
    .single();
  if (!attempt) throw new AppError('Attempt not found', 404);

  // Idempotent submission check
  const { data: existingSubmission } = await supabase
    .from('exam_submissions')
    .select('*')
    .eq('attempt_id', attemptId)
    .maybeSingle();

  if (existingSubmission) {
    const [{ data: existingResult }, sectionSummary] = await Promise.all([
      supabase.from('assessment_results').select('*').eq('attempt_id', attemptId).maybeSingle(),
      fetchSectionSummaryForAttempt(attemptId, attempt.assessment_id),
    ]);
    return { idempotent: true, submission: existingSubmission, result: existingResult, sectionSummary };
  }

  const nowIso = new Date().toISOString();
  const { data: submission, error: subErr } = await supabase
    .from('exam_submissions')
    .insert({
      organization_id: attempt.organization_id,
      attempt_id: attempt.id,
      assessment_id: attempt.assessment_id,
      student_id: attempt.student_id,
      submission_mode: submissionMode,
      idempotency_key: idempotencyKey ?? `submit_${attempt.id}`,
      submitted_at: nowIso,
    })
    .select('*')
    .single();

  if (subErr) {
    // Handle concurrent submit race cleanly
    const [{ data: raceResult }, sectionSummary] = await Promise.all([
      supabase.from('assessment_results').select('*').eq('attempt_id', attemptId).maybeSingle(),
      fetchSectionSummaryForAttempt(attemptId, attempt.assessment_id),
    ]);
    return { idempotent: true, submission: null, result: raceResult, sectionSummary };
  }

  const [assessmentRes, sectionsRes, aqRes, answersRes] = await Promise.all([
    supabase.from('assessments').select('*').eq('id', attempt.assessment_id).single(),
    supabase
      .from('assessment_sections')
      .select('id, section_number, section_name, section_marks')
      .eq('assessment_id', attempt.assessment_id),
    supabase
      .from('assessment_questions')
      .select('*, question_bank(*, question_options(*))')
      .eq('assessment_id', attempt.assessment_id),
    supabase.from('student_exam_answers').select('*').eq('attempt_id', attempt.id),
  ]);

  const assessment = assessmentRes.data!;
  const sections = sectionsRes.data ?? [];
  const questions = aqRes.data ?? [];
  const answers = answersRes.data ?? [];
  const sectionSummary = computeSectionSubmissionSummary(sections, questions, answers);

  let autoMarks = 0;
  let computedTotalMarks = 0;
  let hasPendingManual = false;
  const awardedMarksByAqId = new Map<string, number>();
  const manualItems: Array<{
    answerId: string;
    assessmentQuestionId: string;
    maxMarks: number;
  }> = [];

  for (const aq of questions) {
    const qb = aq.question_bank;
    const qMarks = Number(aq.marks_override ?? qb.marks ?? 0);
    const qNeg = assessment.negative_marking_enabled
      ? Number(aq.negative_marks_override ?? qb.negative_marks ?? assessment.negative_marks_per_question ?? 0)
      : 0;

    computedTotalMarks += qMarks;
    const ans = answers.find((a) => a.assessment_question_id === aq.id);
    if (!ans || ans.is_cleared) continue;

    // Code / SQL auto-evaluation via hidden + sample test cases if provided
    if (
      qb.assessment_kind === 'technical' &&
      ['write_code', 'sql_query', 'code_completion', 'debugging'].includes(qb.technical_type ?? '') &&
      ans.code_submission &&
      ((qb.hidden_test_cases?.length ?? 0) > 0 || (qb.sample_test_cases?.length ?? 0) > 0)
    ) {
      const allCases = [...(qb.sample_test_cases ?? []), ...(qb.hidden_test_cases ?? [])] as TestCase[];
      const sandboxRes = await runCodeInIsolatedSandbox({
        language: ans.code_language || qb.programming_language || 'javascript',
        code: ans.code_submission,
        testCases: allCases,
        timeoutMs: qb.execution_timeout_ms,
        maxBytes: qb.max_submission_bytes,
      });

      if (sandboxRes.executed && sandboxRes.totalCount > 0) {
        const ratio = sandboxRes.passedCount / sandboxRes.totalCount;
        const awarded = Number((qMarks * ratio).toFixed(2));
        autoMarks += awarded;
        awardedMarksByAqId.set(aq.id, awarded);
        await supabase
          .from('student_exam_answers')
          .update({
            sandbox_result: sandboxRes,
            is_correct: sandboxRes.passedCount === sandboxRes.totalCount,
            marks_awarded: awarded,
          })
          .eq('id', ans.id);
        continue;
      } else {
        hasPendingManual = true;
        manualItems.push({ answerId: ans.id, assessmentQuestionId: aq.id, maxMarks: qMarks });
        continue;
      }
    }

    const evalRes = evaluateObjectiveAnswer(
      qb,
      (ans.answer_payload ?? {}) as Record<string, unknown>,
      qMarks,
      qNeg
    );

    if (evalRes.autoEvaluated) {
      autoMarks += evalRes.marksAwarded;
      awardedMarksByAqId.set(aq.id, evalRes.marksAwarded);
      await supabase
        .from('student_exam_answers')
        .update({
          is_correct: evalRes.isCorrect,
          marks_awarded: evalRes.marksAwarded,
        })
        .eq('id', ans.id);
    } else {
      hasPendingManual = true;
      manualItems.push({ answerId: ans.id, assessmentQuestionId: aq.id, maxMarks: qMarks });
    }
  }

  const sectionResults = computeSectionWiseResults(
    sections,
    questions,
    answers.map((a) => ({
      ...a,
      marks_awarded: awardedMarksByAqId.get(a.assessment_question_id) ?? 0,
    }))
  );

  const totalMarks = Number(assessment.total_marks || computedTotalMarks || 100);
  const obtainedMarks = Math.max(0, Number(autoMarks.toFixed(2)));
  const percentage = totalMarks > 0 ? Number(Math.min(100, (obtainedMarks / totalMarks) * 100).toFixed(2)) : 0;
  const passed = obtainedMarks >= Number(assessment.pass_marks ?? 0);
  const gradingStatus = hasPendingManual ? 'manual_pending' : 'auto_graded';

  await supabase
    .from('exam_attempts')
    .update({
      status: submissionMode === 'manual' ? 'submitted' : 'auto_submitted',
      submitted_at: nowIso,
    })
    .eq('id', attempt.id);

  const { data: result, error: resErr } = await supabase
    .from('assessment_results')
    .insert({
      organization_id: attempt.organization_id,
      attempt_id: attempt.id,
      assessment_id: attempt.assessment_id,
      student_id: attempt.student_id,
      college_id: attempt.college_id,
      total_marks: totalMarks,
      auto_graded_marks: obtainedMarks,
      manual_graded_marks: 0,
      obtained_marks: obtainedMarks,
      percentage,
      passed,
      grading_status: gradingStatus,
      section_results: sectionResults,
      published_to_student: false,
      evaluated_at: nowIso,
    })
    .select('*')
    .single();

  if (resErr) throw new AppError(resErr.message, 400);

  if (manualItems.length > 0 && result) {
    await supabase.from('manual_grading').insert(
      manualItems.map((m) => ({
        organization_id: attempt.organization_id,
        result_id: result.id,
        answer_id: m.answerId,
        assessment_question_id: m.assessmentQuestionId,
        max_marks: m.maxMarks,
        status: 'manual_pending',
      }))
    );
  }

  return { idempotent: false, submission, result, sectionSummary };
}
