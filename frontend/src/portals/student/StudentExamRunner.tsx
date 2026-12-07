import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Clock,
  Flag,
  ChevronLeft,
  ChevronRight,
  Save,
  Eraser,
  Send,
  Wifi,
  WifiOff,
  CheckCircle2,
  Play,
  AlertTriangle,
  Lock,
  Timer,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { loadPendingQueue, useExamAutosave } from '../../hooks/useExamAutosave';
import { useToast } from '../../hooks/useToast';
import { Badge, Button, Card, Modal, PageLoader } from '../../components/ui/Primitives';
import { CodeEditor } from '../../components/CodeEditor';
import { LatexText } from '../../components/LatexText';
import { RichTextContent } from '../../components/RichTextContent';

interface ExamSessionData {
  assessment: {
    id: string;
    title: string;
    assessment_kind: 'general' | 'technical';
    subject_name: string;
    instructions?: string;
    total_duration_minutes: number;
    total_marks: number;
    pass_marks: number;
    auto_submit?: boolean;
  };
  attempt: {
    id: string;
    server_deadline_at: string;
    current_section_number: number;
  };
  sections: Array<{
    id: string;
    section_number: number;
    section_name: string;
    section_timer_minutes?: number | null;
    allow_question_navigation?: boolean;
    allow_question_review?: boolean;
    allow_section_switch?: boolean;
    auto_switch_to_next: boolean;
    prevent_return_to_completed: boolean;
  }>;
  attemptSections: Array<{
    section_id: string;
    section_number: number;
    section_deadline_at?: string | null;
    is_locked: boolean;
  }>;
  questions: Array<{
    id: string;
    section_id: string;
    marks_override?: number | null;
    timer_seconds_override?: number | null;
    question_bank: {
      id: string;
      assessment_kind: 'general' | 'technical';
      general_type?: string | null;
      technical_type?: string | null;
      question_text: string;
      formula_latex?: string | null;
      marks: number;
      individual_timer_seconds?: number | null;
      programming_language?: string | null;
      starter_code?: string | null;
      sample_test_cases?: Array<{ input: string; expectedOutput: string }>;
      question_options?: Array<{ id: string; option_key: string; option_text: string; formula_latex?: string | null }>;
    };
  }>;
  savedAnswers: Array<{
    assessment_question_id: string;
    answer_payload: Record<string, unknown>;
    code_submission?: string | null;
    code_language?: string | null;
    is_cleared: boolean;
  }>;
  reviewFlags: Array<{
    assessment_question_id: string;
    is_marked_for_review: boolean;
  }>;
  proctoringNotice: {
    tabSwitchMonitoringEnabled: boolean;
    maxWarnings: number;
    message: string;
  };
}

interface SectionSummaryRow {
  sectionId: string;
  sectionNumber: number;
  sectionName: string;
  totalQuestions: number;
  attemptedQuestions: number;
  unattemptedQuestions: number;
}

interface SectionSummaryData {
  rows: SectionSummaryRow[];
  totals: {
    totalQuestions: number;
    attemptedQuestions: number;
    unattemptedQuestions: number;
  };
}

function isQuestionAttemptedClient(
  payload?: Record<string, unknown>,
  codeObj?: { code: string; language: string }
): boolean {
  if (codeObj && typeof codeObj.code === 'string' && codeObj.code.trim().length > 0) {
    return true;
  }
  if (!payload) return false;
  if (typeof payload.selectedKey === 'string' && payload.selectedKey.trim().length > 0) return true;
  if (Array.isArray(payload.selectedKeys) && payload.selectedKeys.length > 0) return true;
  if (typeof payload.text === 'string' && payload.text.trim().length > 0) return true;
  if (Array.isArray(payload.orderedKeys) && payload.orderedKeys.length > 0) return true;
  if (Array.isArray(payload.pairs) && payload.pairs.length > 0) return true;
  if (payload.pairs && typeof payload.pairs === 'object' && Object.keys(payload.pairs).length > 0) return true;
  return false;
}

function SectionSummaryTable({ summary }: { summary: SectionSummaryData }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white text-left">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-xs uppercase text-slate-600 border-b border-slate-200">
          <tr>
            <th className="px-3.5 py-2.5 font-semibold">Section</th>
            <th className="px-3.5 py-2.5 font-semibold text-center">No. of Questions</th>
            <th className="px-3.5 py-2.5 font-semibold text-center">Attempted</th>
            <th className="px-3.5 py-2.5 font-semibold text-center">Unattempted</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {summary.rows.map((row) => (
            <tr key={row.sectionId}>
              <td className="px-3.5 py-2.5 font-medium text-[#0F1E3D]">
                S{row.sectionNumber}: {row.sectionName}
              </td>
              <td className="px-3.5 py-2.5 text-center font-medium text-slate-700">{row.totalQuestions}</td>
              <td className="px-3.5 py-2.5 text-center font-semibold text-emerald-700">{row.attemptedQuestions}</td>
              <td className="px-3.5 py-2.5 text-center font-semibold text-amber-700">{row.unattemptedQuestions}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="bg-slate-100/80 border-t-2 border-slate-200 font-bold text-[#0F1E3D]">
          <tr>
            <td className="px-3.5 py-2.5">Total</td>
            <td className="px-3.5 py-2.5 text-center">{summary.totals.totalQuestions}</td>
            <td className="px-3.5 py-2.5 text-center text-emerald-700">{summary.totals.attemptedQuestions}</td>
            <td className="px-3.5 py-2.5 text-center text-amber-700">{summary.totals.unattemptedQuestions}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function formatSeconds(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export default function StudentExamRunner() {
  const { assessmentId } = useParams<{ assessmentId: string }>();
  const navigate = useNavigate();
  const { pushToast } = useToast();

  const [session, setSession] = useState<ExamSessionData | null>(null);
  const [started, setStarted] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submitDialogOpen, setSubmitDialogOpen] = useState(false);
  const [submittedResult, setSubmittedResult] = useState<Record<string, unknown> | null>(null);
  const [submittedSummary, setSubmittedSummary] = useState<SectionSummaryData | null>(null);

  const [activeSectionNumber, setActiveSectionNumber] = useState(1);
  const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, Record<string, unknown>>>({});
  const [codeSubmissions, setCodeSubmissions] = useState<Record<string, { code: string; language: string }>>({});
  const [reviewFlags, setReviewFlags] = useState<Record<string, boolean>>({});
  const [secondsLeft, setSecondsLeft] = useState<number>(3600);
  const [sectionSecondsLeft, setSectionSecondsLeft] = useState<number | null>(null);
  const [questionTimers, setQuestionTimers] = useState<Record<string, number>>({});
  const [tabWarnings, setTabWarnings] = useState(0);
  const [sandboxOut, setSandboxOut] = useState<Record<string, unknown> | null>(null);
  const [runningCode, setRunningCode] = useState(false);
  const expiredSectionsRef = useRef<Set<string>>(new Set());
  const expiredQuestionsRef = useRef<Set<string>>(new Set());
  const sectionSwitchBusyRef = useRef(false);

  const attemptId = session?.attempt.id ?? null;
  const { status: saveStatus, pendingCount, queueAndSave, flushPendingQueue } = useExamAutosave(attemptId);

  const startOrResume = useCallback(async () => {
    if (!assessmentId) return;
    setLoading(true);
    try {
      const data = await apiRequest<ExamSessionData>(`/exam-engine/student/exams/${assessmentId}/start`, {
        method: 'POST',
      });
      setSession(data);
      setActiveSectionNumber(data.attempt.current_section_number || 1);

      const ansMap: Record<string, Record<string, unknown>> = {};
      const codeMap: Record<string, { code: string; language: string }> = {};
      for (const a of data.savedAnswers) {
        if (!a.is_cleared) {
          ansMap[a.assessment_question_id] = a.answer_payload || {};
          if (a.code_submission !== null && a.code_submission !== undefined) {
            codeMap[a.assessment_question_id] = {
              code: a.code_submission,
              language: a.code_language || 'python',
            };
          }
        }
      }

      // Restore any unsent offline pending answers from localStorage
      const pending = loadPendingQueue(data.attempt.id);
      for (const pkt of Object.values(pending)) {
        if (!pkt.isCleared) {
          ansMap[pkt.assessmentQuestionId] = pkt.answerPayload;
          if (pkt.codeSubmission !== undefined) {
            codeMap[pkt.assessmentQuestionId] = {
              code: pkt.codeSubmission,
              language: pkt.codeLanguage || 'python',
            };
          }
        }
      }

      const flagMap: Record<string, boolean> = {};
      for (const f of data.reviewFlags) {
        flagMap[f.assessment_question_id] = f.is_marked_for_review;
      }

      setAnswers(ansMap);
      setCodeSubmissions(codeMap);
      setReviewFlags(flagMap);
      setSecondsLeft(Math.max(0, Math.floor((new Date(data.attempt.server_deadline_at).getTime() - Date.now()) / 1000)));
      setStarted(true);
    } catch (err) {
      pushToast('error', (err as Error).message);
      navigate('/student/exams');
    } finally {
      setLoading(false);
    }
  }, [assessmentId, navigate, pushToast]);

  useEffect(() => {
    // Load metadata preview or start directly
    if (!started && assessmentId) {
      setLoading(false);
    }
  }, [assessmentId, started]);

  const handleSubmitExam = useCallback(
    async (mode: 'manual' | 'auto_timer' | 'auto_section' = 'manual') => {
      if (!attemptId || submitting) return;
      setSubmitting(true);
      try {
        await flushPendingQueue();
        const res = await apiRequest<{ result: Record<string, unknown>; sectionSummary?: SectionSummaryData }>(
          `/exam-engine/attempts/${attemptId}/submit`,
          {
            method: 'POST',
            idempotencyKey: `submit_${attemptId}_${mode}`,
            body: JSON.stringify({ submissionMode: mode }),
          }
        );
        setSubmittedResult(res.result);
        setSubmittedSummary(res.sectionSummary ?? null);
        setSubmitDialogOpen(false);
        pushToast('success', 'Examination submitted securely!');
      } catch (err) {
        pushToast('error', (err as Error).message);
      } finally {
        setSubmitting(false);
      }
    },
    [attemptId, submitting, flushPendingQueue, pushToast]
  );

  const sortedSections = useMemo(
    () => (session ? [...session.sections].sort((a, b) => a.section_number - b.section_number) : []),
    [session]
  );

  const currentSection = useMemo(
    () => sortedSections.find((s) => s.section_number === activeSectionNumber) ?? sortedSections[0],
    [sortedSections, activeSectionNumber]
  );

  const activeAttemptSection = useMemo(
    () => (currentSection ? session?.attemptSections.find((a) => a.section_id === currentSection.id) : undefined),
    [session, currentSection]
  );

  const nextSection = useMemo(() => {
    if (!currentSection) return undefined;
    return sortedSections.find((s) => s.section_number > currentSection.section_number);
  }, [sortedSections, currentSection]);

  const sectionQuestions = useMemo(() => {
    if (!session) return [];
    if (!currentSection) return session.questions;
    return session.questions.filter((q) => q.section_id === currentSection.id);
  }, [session, currentSection]);

  const activeQuestion = sectionQuestions[currentQuestionIndex] ?? null;

  const activeQuestionLimitSeconds = useMemo(() => {
    if (!activeQuestion) return null;
    const raw = activeQuestion.timer_seconds_override ?? activeQuestion.question_bank.individual_timer_seconds;
    return typeof raw === 'number' && raw > 0 ? Math.round(raw) : null;
  }, [activeQuestion]);

  const questionSecondsLeft = useMemo(() => {
    if (!activeQuestion || !activeQuestionLimitSeconds) return null;
    return questionTimers[activeQuestion.id] ?? activeQuestionLimitSeconds;
  }, [activeQuestion, activeQuestionLimitSeconds, questionTimers]);

  const persistCurrentQuestion = useCallback(
    (aqId: string, payload?: Record<string, unknown>, codeObj?: { code: string; language: string }, cleared = false, marked?: boolean) => {
      void queueAndSave({
        assessmentQuestionId: aqId,
        answerPayload: payload ?? answers[aqId] ?? {},
        codeSubmission: codeObj?.code ?? codeSubmissions[aqId]?.code,
        codeLanguage: codeObj?.language ?? codeSubmissions[aqId]?.language,
        isCleared: cleared,
        isMarkedForReview: marked ?? reviewFlags[aqId],
      });
    },
    [answers, codeSubmissions, reviewFlags, queueAndSave]
  );

  const switchSection = useCallback(
    async (nextSecNumber: number, trigger: 'manual' | 'timer_expired' | 'section_complete' = 'manual') => {
      if (!session || !attemptId || sectionSwitchBusyRef.current) return;
      const targetAttemptSec = session.attemptSections.find((s) => s.section_number === nextSecNumber);
      if (targetAttemptSec?.is_locked) {
        pushToast('error', 'This section is locked and cannot be revisited.');
        return;
      }
      if (trigger === 'manual' && currentSection && currentSection.allow_section_switch === false) {
        pushToast('error', 'Free section switching is disabled by the administrator for this section.');
        return;
      }
      const nextSec = session.sections.find((s) => s.section_number === nextSecNumber);
      if (!nextSec) return;

      sectionSwitchBusyRef.current = true;
      try {
        if (activeQuestion) {
          persistCurrentQuestion(activeQuestion.id);
        }
        const res = await apiRequest<{ attemptSections: ExamSessionData['attemptSections'] }>(
          `/exam-engine/attempts/${attemptId}/sections/switch`,
          {
            method: 'POST',
            body: JSON.stringify({
              completedSectionId: currentSection?.id,
              nextSectionId: nextSec.id,
              nextSectionNumber: nextSecNumber,
              trigger,
            }),
          }
        );
        setSession((prev) => (prev ? { ...prev, attemptSections: res.attemptSections } : prev));
        setActiveSectionNumber(nextSecNumber);
        setCurrentQuestionIndex(0);
        setSandboxOut(null);
      } catch (err) {
        pushToast('error', (err as Error).message);
      } finally {
        sectionSwitchBusyRef.current = false;
      }
    },
    [session, attemptId, currentSection, activeQuestion, persistCurrentQuestion, pushToast]
  );

  // Server-controlled overall exam countdown timer
  useEffect(() => {
    if (!started || !session || submittedResult) return;
    const interval = setInterval(() => {
      const rem = Math.max(
        0,
        Math.floor((new Date(session.attempt.server_deadline_at).getTime() - Date.now()) / 1000)
      );
      setSecondsLeft(rem);
      if (rem <= 0) {
        clearInterval(interval);
        void handleSubmitExam('auto_timer');
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [started, session, submittedResult, handleSubmitExam]);

  // Section countdown timer & auto-open next section when time finishes
  useEffect(() => {
    if (!started || !session || submittedResult || !currentSection || !activeAttemptSection?.section_deadline_at) {
      setSectionSecondsLeft(null);
      return;
    }

    const deadlineMs = new Date(activeAttemptSection.section_deadline_at).getTime();
    const updateRem = () => {
      const rem = Math.max(0, Math.floor((deadlineMs - Date.now()) / 1000));
      setSectionSecondsLeft(rem);
      if (rem <= 0 && !expiredSectionsRef.current.has(currentSection.id)) {
        expiredSectionsRef.current.add(currentSection.id);
        const targetNext = nextSection;
        if (targetNext && !session.attemptSections.find((a) => a.section_id === targetNext.id)?.is_locked) {
          if (currentSection.auto_switch_to_next !== false) {
            pushToast('info', `Time completed for Section ${currentSection.section_number}. Opening next section.`);
            void switchSection(targetNext.section_number, 'timer_expired');
          } else {
            pushToast('info', `Time completed for Section ${currentSection.section_number}. Click "Open Next Section" to continue.`);
          }
        } else if (!targetNext && (currentSection.auto_switch_to_next !== false || session.assessment.auto_submit)) {
          void handleSubmitExam('auto_section');
        }
      }
    };

    updateRem();
    const timer = setInterval(updateRem, 1000);
    return () => clearInterval(timer);
  }, [
    started,
    session,
    submittedResult,
    currentSection,
    activeAttemptSection?.section_deadline_at,
    nextSection,
    switchSection,
    handleSubmitExam,
    pushToast,
  ]);

  // Initialize question timer when entering a question with individual_timer_seconds
  useEffect(() => {
    if (!activeQuestion || !activeQuestionLimitSeconds) return;
    setQuestionTimers((prev) =>
      prev[activeQuestion.id] !== undefined ? prev : { ...prev, [activeQuestion.id]: activeQuestionLimitSeconds }
    );
  }, [activeQuestion, activeQuestionLimitSeconds]);

  // Active Question countdown timer & auto-advance once time finishes
  useEffect(() => {
    if (!started || !session || submittedResult || !activeQuestion || !activeQuestionLimitSeconds) return;

    const timer = setInterval(() => {
      setQuestionTimers((prev) => {
        const current = prev[activeQuestion.id] ?? activeQuestionLimitSeconds;
        const nextVal = Math.max(0, current - 1);
        return nextVal === current ? prev : { ...prev, [activeQuestion.id]: nextVal };
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [started, session, submittedResult, activeQuestion, activeQuestionLimitSeconds]);

  // React to question timer reaching 0
  useEffect(() => {
    if (
      !started ||
      !session ||
      submittedResult ||
      !activeQuestion ||
      questionSecondsLeft === null ||
      questionSecondsLeft > 0 ||
      expiredQuestionsRef.current.has(activeQuestion.id)
    ) {
      return;
    }
    expiredQuestionsRef.current.add(activeQuestion.id);
    persistCurrentQuestion(activeQuestion.id);

    if (currentQuestionIndex < sectionQuestions.length - 1) {
      pushToast('info', 'Question time completed. Moving to next question.');
      setCurrentQuestionIndex((idx) => Math.min(sectionQuestions.length - 1, idx + 1));
      setSandboxOut(null);
    } else if (nextSection && currentSection?.auto_switch_to_next !== false) {
      pushToast('info', 'Question time completed. Opening next section.');
      void switchSection(nextSection.section_number, 'timer_expired');
    } else if (!nextSection) {
      pushToast('info', 'Time completed for this question.');
    }
  }, [
    started,
    session,
    submittedResult,
    activeQuestion,
    questionSecondsLeft,
    currentQuestionIndex,
    sectionQuestions.length,
    nextSection,
    currentSection,
    persistCurrentQuestion,
    switchSection,
    pushToast,
  ]);

  // Tab switch monitoring (transparent notice, never claims hard OS lock)
  useEffect(() => {
    if (!started || !session?.proctoringNotice.tabSwitchMonitoringEnabled || !attemptId || submittedResult) return;
    const onVisibilityChange = () => {
      if (document.hidden) {
        setTabWarnings((c) => c + 1);
        void apiRequest(`/exam-engine/attempts/${attemptId}/events`, {
          method: 'POST',
          body: JSON.stringify({ eventType: 'tab_switch', eventData: { timestamp: new Date().toISOString() } }),
        }).catch(() => undefined);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [started, session, attemptId, submittedResult]);

  const clientSectionSummary = useMemo<SectionSummaryData>(() => {
    if (!session) {
      return { rows: [], totals: { totalQuestions: 0, attemptedQuestions: 0, unattemptedQuestions: 0 } };
    }
    const counts = new Map<string, { total: number; attempted: number }>();
    for (const s of sortedSections) counts.set(s.id, { total: 0, attempted: 0 });

    let unassignedTotal = 0;
    let unassignedAttempted = 0;
    for (const q of session.questions) {
      const attempted = isQuestionAttemptedClient(answers[q.id], codeSubmissions[q.id]);
      const bucket = q.section_id ? counts.get(q.section_id) : undefined;
      if (bucket) {
        bucket.total += 1;
        if (attempted) bucket.attempted += 1;
      } else {
        unassignedTotal += 1;
        if (attempted) unassignedAttempted += 1;
      }
    }

    const rows: SectionSummaryRow[] = sortedSections.map((s) => {
      const c = counts.get(s.id) ?? { total: 0, attempted: 0 };
      return {
        sectionId: s.id,
        sectionNumber: s.section_number,
        sectionName: s.section_name,
        totalQuestions: c.total,
        attemptedQuestions: c.attempted,
        unattemptedQuestions: Math.max(0, c.total - c.attempted),
      };
    });

    if (unassignedTotal > 0) {
      rows.push({
        sectionId: 'unassigned',
        sectionNumber: rows.length + 1,
        sectionName: 'General',
        totalQuestions: unassignedTotal,
        attemptedQuestions: unassignedAttempted,
        unattemptedQuestions: Math.max(0, unassignedTotal - unassignedAttempted),
      });
    }

    const totals = rows.reduce(
      (acc, r) => ({
        totalQuestions: acc.totalQuestions + r.totalQuestions,
        attemptedQuestions: acc.attemptedQuestions + r.attemptedQuestions,
        unattemptedQuestions: acc.unattemptedQuestions + r.unattemptedQuestions,
      }),
      { totalQuestions: 0, attemptedQuestions: 0, unattemptedQuestions: 0 }
    );

    return { rows, totals };
  }, [session, sortedSections, answers, codeSubmissions]);

  if (loading) return <PageLoader />;

  if (!started) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <Card className="max-w-xl w-full p-8 space-y-5">
          <Badge tone="purple">Examination Briefing</Badge>
          <h1 className="text-2xl font-bold text-[#0F1E3D]">Ready to Begin Your Examination?</h1>
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
            <div>
              <strong>Monitoring Notice:</strong> Answers auto-save automatically after every change and during navigation. Tab switches are logged and reported to instructors. Official submission deadlines are enforced by the server.
            </div>
          </div>
          <div className="flex gap-3">
            <Button variant="outline" onClick={() => navigate('/student/exams')}>Back to Exams</Button>
            <Button onClick={startOrResume} className="flex-1">
              <Play className="w-4 h-4" /> Start / Resume Examination
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  if (submittedResult) {
    const activeSummary = submittedSummary ?? clientSectionSummary;
    const isPublishedToStudent = Boolean(submittedResult.published_to_student);
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <Card className="max-w-2xl w-full p-6 sm:p-8 text-center space-y-5">
          <div className="w-14 h-14 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-8 h-8" />
          </div>
          <div className="space-y-1">
            <h2 className="text-2xl font-bold text-[#0F1E3D]">Examination Submitted!</h2>
            <p className="text-sm text-slate-500">
              All saved answers were verified and submitted securely.
            </p>
          </div>

          <div className="space-y-2 text-left">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Section-Wise Question Summary
            </h3>
            <SectionSummaryTable summary={activeSummary} />
          </div>

          {isPublishedToStudent ? (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm space-y-1 text-emerald-950">
              <p>Marks Obtained: <strong>{String(submittedResult.obtained_marks)} / {String(submittedResult.total_marks)}</strong></p>
              <p>Percentage: <strong>{String(submittedResult.percentage)}%</strong></p>
              <p>Grading Status: <strong className="capitalize">{String(submittedResult.grading_status).replace('_', ' ')}</strong></p>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-sm space-y-1 text-amber-900">
              <p className="font-semibold">Result Pending Admin Acceptance</p>
              <p className="text-xs text-amber-800">
                Your marks and scorecard will appear in your Results tab once accepted and published by the administrator.
              </p>
            </div>
          )}

          <Button
            onClick={() => navigate(isPublishedToStudent ? '/student/results' : '/student/exams')}
            className="w-full"
          >
            {isPublishedToStudent ? 'Go to Results' : 'Back to Exams'}
          </Button>
        </Card>
      </div>
    );
  }

  if (!session || !activeQuestion) return <PageLoader />;

  const qb = activeQuestion.question_bank;
  const qType = qb.general_type || qb.technical_type || '';
  const isOptionType = ['multiple_choice', 'true_false', 'tech_multiple_choice'].includes(qType);
  const isMultiSelect = ['multiple_select', 'tech_multiple_select'].includes(qType);
  const isCodeType = ['write_code', 'sql_query', 'code_completion', 'debugging'].includes(qType);
  const currentAns = answers[activeQuestion.id] ?? {};
  const currentCode = codeSubmissions[activeQuestion.id] ?? {
    code: qb.starter_code || '',
    language: qb.programming_language || 'python',
  };

  return (
    <div className="min-h-dvh w-full overflow-x-clip bg-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="bg-[#0F1E3D] text-white px-3 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-2 sm:gap-3 shadow">
        <div className="min-w-0">
          <h1 className="font-bold text-sm sm:text-lg truncate">{session.assessment.title}</h1>
          <p className="text-xs text-slate-300 truncate">{session.assessment.subject_name}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {tabWarnings > 0 && (
            <Badge tone="red">Tab Switches Logged: {tabWarnings}</Badge>
          )}
          <div className="flex items-center gap-1.5 text-xs px-3 py-1 rounded-full bg-white/10">
            {saveStatus === 'offline_queued' ? (
              <><WifiOff className="w-3.5 h-3.5 text-amber-300" /> Offline ({pendingCount} queued)</>
            ) : saveStatus === 'saving' ? (
              <><Wifi className="w-3.5 h-3.5 text-violet-300 animate-pulse" /> Saving...</>
            ) : (
              <><CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" /> Saved</>
            )}
          </div>
          {sectionSecondsLeft !== null && (
            <div
              className={`px-3.5 py-1.5 rounded-xl font-mono text-xs sm:text-sm font-bold flex items-center gap-1.5 ${
                sectionSecondsLeft <= 15
                  ? 'bg-rose-600 animate-pulse'
                  : sectionSecondsLeft <= 60
                    ? 'bg-amber-600'
                    : 'bg-indigo-600'
              }`}
              title="Active Section Timer"
            >
              <Timer className="w-4 h-4" />
              S{activeSectionNumber}: {formatSeconds(sectionSecondsLeft)}
            </div>
          )}
          <div
            className={`px-3.5 py-1.5 rounded-xl font-mono text-xs sm:text-sm font-bold flex items-center gap-1.5 ${secondsLeft < 300 ? 'bg-rose-600' : 'bg-violet-700'}`}
            title="Total Exam Timer"
          >
            <Clock className="w-4 h-4" />
            Exam: {formatSeconds(secondsLeft)}
          </div>
          <Button size="sm" variant="danger" onClick={() => setSubmitDialogOpen(true)}>
            <Send className="w-3.5 h-3.5" /> Submit
          </Button>
        </div>
      </header>

      {/* Section Tabs */}
      {sortedSections.length > 0 && (
        <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-2 flex items-center justify-between gap-3 overflow-x-auto">
          <div className="flex gap-2">
            {sortedSections.map((sec) => {
              const locked = session.attemptSections.find((a) => a.section_id === sec.id)?.is_locked;
              const active = sec.section_number === activeSectionNumber;
              const allowManualSwitch = currentSection?.allow_section_switch !== false;
              const manualBlocked = !active && !allowManualSwitch;
              const isDisabled = Boolean(locked || manualBlocked);
              return (
                <button
                  key={sec.id}
                  disabled={isDisabled}
                  title={
                    locked
                      ? 'Section locked'
                      : manualBlocked
                        ? 'Section switching disabled by Admin until current section completes'
                        : `Switch to ${sec.section_name}`
                  }
                  onClick={() => void switchSection(sec.section_number, 'manual')}
                  className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors inline-flex items-center gap-1.5 ${
                    isDisabled
                      ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                      : active
                        ? 'bg-violet-700 text-white cursor-pointer'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer'
                  }`}
                >
                  {(locked || manualBlocked) && <Lock className="w-3 h-3" />}
                  {sec.section_number}. {sec.section_name}
                  {sec.section_timer_minutes ? ` (${sec.section_timer_minutes}m)` : ''}
                  {locked ? ' • Locked' : ''}
                </button>
              );
            })}
          </div>
          {sectionSecondsLeft === 0 && nextSection && (
            <Button
              size="sm"
              onClick={() => void switchSection(nextSection.section_number, 'timer_expired')}
              className="shrink-0"
            >
              Time Completed — Open Next Section <ChevronRight className="w-4 h-4" />
            </Button>
          )}
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="flex-1 max-w-[1800px] w-full mx-auto px-3 sm:px-5 lg:px-8 py-4 sm:py-6 grid grid-cols-1 lg:grid-cols-4 gap-4 sm:gap-6 min-w-0">
        {/* Left Question Palette */}
        <Card className="p-4 h-fit order-2 lg:order-1">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-xs font-bold uppercase text-slate-500">
              Question Palette ({sectionQuestions.length})
            </h3>
            {currentSection?.allow_question_navigation === false && (
              <Badge tone="amber">Sequential Only</Badge>
            )}
          </div>
          <div className="grid grid-cols-5 gap-2">
            {sectionQuestions.map((q, idx) => {
              const isCurrent = idx === currentQuestionIndex;
              const isAnswered = Boolean(answers[q.id] && Object.keys(answers[q.id]).length > 0) || Boolean(codeSubmissions[q.id]?.code);
              const isFlagged = Boolean(reviewFlags[q.id]);
              const navRestricted = currentSection?.allow_question_navigation === false && idx !== currentQuestionIndex;
              return (
                <button
                  key={q.id}
                  disabled={navRestricted}
                  onClick={() => {
                    persistCurrentQuestion(activeQuestion.id);
                    setCurrentQuestionIndex(idx);
                    setSandboxOut(null);
                  }}
                  className={`h-9 rounded-lg text-xs font-bold border transition-all ${
                    navRestricted ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
                  } ${
                    isCurrent
                      ? 'bg-violet-700 text-white border-violet-700 ring-2 ring-violet-300'
                      : isFlagged
                        ? 'bg-amber-100 text-amber-800 border-amber-300'
                        : isAnswered
                          ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
          <div className="mt-4 pt-3 border-t border-slate-100 grid grid-cols-2 gap-2 text-[11px] text-slate-500">
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-emerald-200" /> Answered</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-amber-200" /> Review</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-slate-200" /> Unanswered</span>
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-violet-600" /> Current</span>
          </div>
        </Card>

        {/* Active Question Panel */}
        <Card className="lg:col-span-3 p-6 flex flex-col justify-between gap-6 order-1 lg:order-2">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <span className="text-sm font-bold text-violet-700">
                Question {currentQuestionIndex + 1} of {sectionQuestions.length}
              </span>
              <div className="flex items-center gap-2">
                {questionSecondsLeft !== null && (
                  <Badge tone={questionSecondsLeft <= 10 ? 'red' : 'amber'}>
                    <Timer className="w-3.5 h-3.5 inline mr-1" />
                    Q Timer: {formatSeconds(questionSecondsLeft)}
                  </Badge>
                )}
                <Badge tone="navy">{activeQuestion.marks_override ?? qb.marks} Marks</Badge>
              </div>
            </div>

            <RichTextContent html={qb.question_text} className="text-base font-medium text-[#0F1E3D]" />

            {qb.formula_latex && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <LatexText formula={qb.formula_latex} displayMode />
              </div>
            )}

            {/* Answer Controls */}
            {isOptionType && (
              <div className="space-y-2.5 pt-2">
                {(qb.question_options ?? []).map((opt) => {
                  const selected = currentAns.selectedKey === opt.option_key;
                  return (
                    <label
                      key={opt.id}
                      className={`flex items-center gap-3 p-3.5 rounded-xl border cursor-pointer transition-all ${
                        selected ? 'border-violet-600 bg-violet-50' : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name={`q_${activeQuestion.id}`}
                        checked={selected}
                        onChange={() => {
                          const payload = { selectedKey: opt.option_key };
                          setAnswers({ ...answers, [activeQuestion.id]: payload });
                          persistCurrentQuestion(activeQuestion.id, payload);
                        }}
                      />
                      <span className="font-bold text-xs text-slate-500">{opt.option_key}.</span>
                      <RichTextContent html={opt.option_text} className="text-sm text-slate-800 flex-1" />
                    </label>
                  );
                })}
              </div>
            )}

            {isMultiSelect && (
              <div className="space-y-2.5 pt-2">
                {(qb.question_options ?? []).map((opt) => {
                  const selectedList = Array.isArray(currentAns.selectedKeys) ? (currentAns.selectedKeys as string[]) : [];
                  const checked = selectedList.includes(opt.option_key);
                  return (
                    <label
                      key={opt.id}
                      className={`flex items-center gap-3 p-3.5 rounded-xl border cursor-pointer ${
                        checked ? 'border-violet-600 bg-violet-50' : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const nextKeys = e.target.checked
                            ? [...selectedList, opt.option_key]
                            : selectedList.filter((k) => k !== opt.option_key);
                          const payload = { selectedKeys: nextKeys };
                          setAnswers({ ...answers, [activeQuestion.id]: payload });
                          persistCurrentQuestion(activeQuestion.id, payload);
                        }}
                      />
                      <span className="font-bold text-xs text-slate-500">{opt.option_key}.</span>
                      <RichTextContent html={opt.option_text} className="text-sm text-slate-800 flex-1" />
                    </label>
                  );
                })}
              </div>
            )}

            {isCodeType && (
              <div className="space-y-3">
                <CodeEditor
                  language={currentCode.language}
                  onLanguageChange={(lang) => {
                    const next = { ...currentCode, language: lang };
                    setCodeSubmissions({ ...codeSubmissions, [activeQuestion.id]: next });
                    persistCurrentQuestion(activeQuestion.id, { hasCode: true }, next);
                  }}
                  value={currentCode.code}
                  onChange={(code) => {
                    const next = { ...currentCode, code };
                    setCodeSubmissions({ ...codeSubmissions, [activeQuestion.id]: next });
                  }}
                />
                <div className="flex items-center gap-3">
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={runningCode}
                    onClick={async () => {
                      setRunningCode(true);
                      try {
                        const res = await apiRequest<Record<string, unknown>>(
                          `/exam-engine/attempts/${attemptId}/run-code`,
                          {
                            method: 'POST',
                            body: JSON.stringify({
                              questionId: qb.id,
                              language: currentCode.language,
                              code: currentCode.code,
                            }),
                          }
                        );
                        setSandboxOut(res);
                      } catch (err) {
                        pushToast('error', (err as Error).message);
                      } finally {
                        setRunningCode(false);
                      }
                    }}
                  >
                    <Play className="w-3.5 h-3.5" /> Run Sample Test Cases
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => persistCurrentQuestion(activeQuestion.id, { hasCode: true }, currentCode)}
                  >
                    <Save className="w-3.5 h-3.5" /> Save Code
                  </Button>
                </div>
                {sandboxOut && (
                  <div className="p-3 rounded-xl bg-slate-900 text-emerald-200 text-xs font-mono whitespace-pre-wrap">
                    {JSON.stringify(sandboxOut, null, 2)}
                  </div>
                )}
              </div>
            )}

            {!isOptionType && !isMultiSelect && !isCodeType && (
              <textarea
                rows={5}
                value={String(currentAns.text ?? '')}
                onChange={(e) => {
                  const payload = { text: e.target.value };
                  setAnswers({ ...answers, [activeQuestion.id]: payload });
                }}
                onBlur={() => persistCurrentQuestion(activeQuestion.id)}
                placeholder="Type your answer here..."
                className="w-full p-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-violet-600"
              />
            )}
          </div>

          {/* Footer Action Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-100">
            <div className="flex flex-wrap gap-2">
              {currentSection?.allow_question_review !== false && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const nextFlag = !reviewFlags[activeQuestion.id];
                    setReviewFlags({ ...reviewFlags, [activeQuestion.id]: nextFlag });
                    persistCurrentQuestion(activeQuestion.id, undefined, undefined, false, nextFlag);
                  }}
                >
                  <Flag className={`w-3.5 h-3.5 ${reviewFlags[activeQuestion.id] ? 'text-amber-600' : ''}`} />
                  {reviewFlags[activeQuestion.id] ? 'Marked' : 'Mark for Review'}
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  const nextAnswers = { ...answers };
                  delete nextAnswers[activeQuestion.id];
                  setAnswers(nextAnswers);
                  persistCurrentQuestion(activeQuestion.id, {}, { code: '', language: currentCode.language }, true);
                }}
              >
                <Eraser className="w-3.5 h-3.5" /> Clear
              </Button>
              <Button size="sm" variant="secondary" onClick={() => persistCurrentQuestion(activeQuestion.id)}>
                <Save className="w-3.5 h-3.5" /> Save Answer
              </Button>
            </div>

            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={currentQuestionIndex === 0 || currentSection?.allow_question_navigation === false}
                onClick={() => {
                  persistCurrentQuestion(activeQuestion.id);
                  setCurrentQuestionIndex((i) => Math.max(0, i - 1));
                }}
              >
                <ChevronLeft className="w-4 h-4" /> Previous
              </Button>
              {currentQuestionIndex < sectionQuestions.length - 1 ? (
                <Button
                  size="sm"
                  onClick={() => {
                    persistCurrentQuestion(activeQuestion.id);
                    setCurrentQuestionIndex((i) => Math.min(sectionQuestions.length - 1, i + 1));
                  }}
                >
                  Next <ChevronRight className="w-4 h-4" />
                </Button>
              ) : nextSection ? (
                <Button
                  size="sm"
                  disabled={
                    currentSection?.allow_section_switch === false &&
                    Boolean(currentSection?.section_timer_minutes) &&
                    (sectionSecondsLeft ?? 1) > 0
                  }
                  title={
                    currentSection?.allow_section_switch === false &&
                    Boolean(currentSection?.section_timer_minutes) &&
                    (sectionSecondsLeft ?? 1) > 0
                      ? 'Next section opens once section timer completes'
                      : `Open ${nextSection.section_name}`
                  }
                  onClick={() =>
                    void switchSection(
                      nextSection.section_number,
                      (sectionSecondsLeft ?? 1) <= 0 ? 'timer_expired' : 'section_complete'
                    )
                  }
                >
                  Next Section <ChevronRight className="w-4 h-4" />
                </Button>
              ) : (
                <Button size="sm" variant="danger" onClick={() => setSubmitDialogOpen(true)}>
                  <Send className="w-3.5 h-3.5" /> Review & Submit
                </Button>
              )}
            </div>
          </div>
        </Card>
      </div>

      <Modal
        open={submitDialogOpen}
        onClose={() => setSubmitDialogOpen(false)}
        title="Submit Examination"
        maxWidth="max-w-xl"
      >
        <div className="space-y-4">
          <p className="text-sm text-slate-600">
            Review your section-wise question summary before final submission. Once submitted, this attempt cannot be reopened.
          </p>
          <SectionSummaryTable summary={clientSectionSummary} />
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => setSubmitDialogOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={submitting} onClick={() => void handleSubmitExam('manual')}>
              Confirm Submit
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
