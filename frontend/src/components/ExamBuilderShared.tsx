import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Plus,
  Layers,
  CheckCircle2,
  School,
  Trash2,
  Eye,
  Send,
  Archive,
  Code2,
  FileText,
  Pencil,
  ArrowUpRight,
  CircleDot,
  CheckSquare,
  Type,
  Database,
  GripVertical,
  X,
  Check,
  Image as ImageIcon,
  ChevronLeft,
  ChevronRight,
  Download,
} from 'lucide-react';
import { apiRequest, downloadProtectedFile } from '../services/api';
import { Badge, Button, Card, CardChip, ConfirmDialog, EmptyState, FileUploadButton, Modal, NotchedCard, PageLoader } from './ui/Primitives';
import { CodeEditor } from './CodeEditor';
import { RichTextEditor } from './RichTextEditor';
import { RichTextContent, stripHtmlToText } from './RichTextContent';
import { useToast } from '../hooks/useToast';
import type { CollegeCard } from '../types';

const GENERAL_QUESTION_TYPES = [
  { value: 'multiple_choice', label: 'Multiple Choice (Single)' },
  { value: 'multiple_select', label: 'Multiple Select (All Correct)' },
  { value: 'true_false', label: 'True or False' },
  { value: 'matching', label: 'Matching (Two Lists)' },
  { value: 'fill_in_blank', label: 'Fill in the Blank' },
  { value: 'short_answer', label: 'Short Answer' },
  { value: 'essay', label: 'Essay / Extended Response' },
  { value: 'ordering', label: 'Ordering / Sequencing' },
  { value: 'labeling', label: 'Labeling (Diagram Parts)' },
  { value: 'calculation', label: 'Calculation / Problem Solving' },
  { value: 'case_study', label: 'Case Study / Scenario-Based' },
  { value: 'definition', label: 'Definitions / Own Words' },
  { value: 'practical', label: 'Practical / Performance Task' },
];

const TECHNICAL_QUESTION_TYPES = [
  { value: 'tech_multiple_choice', label: 'Technical Multiple Choice' },
  { value: 'tech_multiple_select', label: 'Technical Multiple Select' },
  { value: 'code_completion', label: 'Code Completion' },
  { value: 'code_tracing', label: 'Code Tracing' },
  { value: 'debugging', label: 'Debugging' },
  { value: 'write_code', label: 'Write / Implement Code' },
  { value: 'sql_query', label: 'SQL Query Writing' },
  { value: 'command_line', label: 'Command-Line Tasks' },
  { value: 'configuration', label: 'Configuration Tasks' },
  { value: 'network_diagram', label: 'Network / System Diagrams' },
  { value: 'troubleshooting', label: 'Troubleshooting Scenarios' },
  { value: 'tech_calculation', label: 'Technical Calculations' },
  { value: 'tech_short_explanation', label: 'Short Technical Explanations' },
];

export function ExamBuilderShared({ kind }: { kind: 'general' | 'technical' }) {
  const { pushToast } = useToast();
  const [exams, setExams] = useState<Array<Record<string, unknown>>>([]);
  const [colleges, setColleges] = useState<CollegeCard[]>([]);
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [editingExamId, setEditingExamId] = useState<string | null>(null);
  const [clearTarget, setClearTarget] = useState<{ id: string; title: string } | null>(null);
  const [activeExamId, setActiveExamId] = useState<string | null>(null);
  const [examDetail, setExamDetail] = useState<{
    assessment: Record<string, unknown>;
    sections: Array<Record<string, unknown>>;
    questions: Array<Record<string, unknown>>;
    assignments: Array<Record<string, unknown>>;
  } | null>(null);

  const [examForm, setExamForm] = useState({
    title: '',
    subjectName: '',
    topic: '',
    description: '',
    instructions: 'Read all instructions carefully before starting.',
    openingAt: new Date().toISOString().slice(0, 16),
    closingAt: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 16),
    totalDurationMinutes: 60,
    totalMarks: 100,
    passMarks: 40,
    negativeMarkingEnabled: false,
    negativeMarksPerQuestion: 0.25,
    maxAttempts: 1,
    randomQuestions: false,
    shuffleQuestions: false,
    shuffleOptions: false,
    autoSubmit: true,
    showCorrectAnswersAfterSubmit: true,
    openInNewTab: false,
  });

  // Section 1..10 creation
  const [sectionForm, setSectionForm] = useState({
    sectionNumber: 1,
    sectionName: 'Section 1',
    sectionTopic: '',
    instructions: '',
    questionCount: 10,
    sectionMarks: 25,
    sectionNegativeMarks: 0,
    sectionTimerMinutes: '' as string | number,
    hasOptionalTimer: false,
    allowQuestionNavigation: true,
    allowQuestionReview: true,
    allowSectionSwitch: true,
    autoSwitchToNext: true,
    preventReturnToCompleted: false,
  });

  // Question builder
  const sectionsScrollRef = useRef<HTMLDivElement | null>(null);
  const questionCardRef = useRef<HTMLDivElement | null>(null);
  const [targetSectionId, setTargetSectionId] = useState('');
  const [editingQuestion, setEditingQuestion] = useState<{
    questionId: string;
    assessmentQuestionId: string;
  } | null>(null);
  const [showQuestionEditor, setShowQuestionEditor] = useState(false);
  const [richExplanationMode, setRichExplanationMode] = useState(false);
  const [richOptionKeys, setRichOptionKeys] = useState<Record<string, boolean>>({});
  const [qForm, setQForm] = useState({
    type: kind === 'general' ? 'multiple_choice' : 'write_code',
    questionText: '',
    formulaLatex: '',
    marks: '' as string | number,
    negativeMarks: 0,
    individualTimerSeconds: '',
    explanation: '',
    requiresManualGrading: false,
    programmingLanguage: 'python',
    starterCode: '',
    sampleInput: '',
    sampleExpectedOutput: '',
    sampleSqlSetup: '',
    hiddenInput: '',
    hiddenExpectedOutput: '',
    acceptedTextAnswer: '',
    options: [
      { optionKey: 'A', optionText: '', isCorrect: true },
      { optionKey: 'B', optionText: '', isCorrect: false },
      { optionKey: 'C', optionText: '', isCorrect: false },
      { optionKey: 'D', optionText: '', isCorrect: false },
    ],
  });

  // College Assignment Modal
  const toLocalDatetime = (d: Date) => {
    const offset = d.getTimezoneOffset() * 60000;
    return new Date(d.getTime() - offset).toISOString().slice(0, 16);
  };
  const [assignCollege, setAssignCollege] = useState<CollegeCard | null>(null);
  const [listAssignExamId, setListAssignExamId] = useState('');
  const [assignOpeningAt, setAssignOpeningAt] = useState(toLocalDatetime(new Date()));
  const [assignClosingAt, setAssignClosingAt] = useState(toLocalDatetime(new Date(Date.now() + 7 * 86400000)));
  const [assignBranches, setAssignBranches] = useState<string[]>([]);
  const [assignSections, setAssignSections] = useState<string[]>([]);
  const [assignYears, setAssignYears] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);

  // Individual Student Results modal (per College + Assigned Exam)
  const [studentResultsTarget, setStudentResultsTarget] = useState<{
    collegeId: string;
    collegeName: string;
    assessmentId: string;
    assessmentTitle: string;
  } | null>(null);
  const [studentResults, setStudentResults] = useState<Array<Record<string, unknown>>>([]);
  const [loadingStudentResults, setLoadingStudentResults] = useState(false);
  const [editingResultId, setEditingResultId] = useState<string | null>(null);
  const [editingMarksValue, setEditingMarksValue] = useState<string>('');
  const [editingSectionMarks, setEditingSectionMarks] = useState<Record<string, string>>({});
  const [savingResultAction, setSavingResultAction] = useState<string | null>(null);
  const [acceptingAllResults, setAcceptingAllResults] = useState(false);
  const [uploadingExcelResults, setUploadingExcelResults] = useState(false);
  const [excelUploadSummary, setExcelUploadSummary] = useState<{
    updatedCount: number;
    createdCount: number;
    errors: Array<{ row: number; rollNumber: string; error: string }>;
  } | null>(null);
  const [clearStudentResultTarget, setClearStudentResultTarget] = useState<{
    id: string;
    studentName: string;
    rollNumber: string;
  } | null>(null);

  const loadStudentResults = useCallback(
    async (collegeId: string, assessmentId: string) => {
      setLoadingStudentResults(true);
      try {
        const res = await apiRequest<{ results: Array<Record<string, unknown>> }>(
          `/results/assessments?collegeId=${encodeURIComponent(collegeId)}&assessmentId=${encodeURIComponent(assessmentId)}&sort=desc`
        );
        setStudentResults(res.results);
      } catch (err) {
        pushToast('error', (err as Error).message);
      } finally {
        setLoadingStudentResults(false);
      }
    },
    [pushToast]
  );

  const openStudentResults = (target: {
    collegeId: string;
    collegeName: string;
    assessmentId: string;
    assessmentTitle: string;
  }) => {
    setStudentResultsTarget(target);
    setEditingResultId(null);
    setExcelUploadSummary(null);
    void loadStudentResults(target.collegeId, target.assessmentId);
  };

  const handleUploadResultsExcel = async (file: File) => {
    if (!studentResultsTarget) return;
    setUploadingExcelResults(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiRequest<{
        updatedCount: number;
        createdCount: number;
        errors: Array<{ row: number; rollNumber: string; error: string }>;
      }>(
        `/results/assessments/${studentResultsTarget.assessmentId}/college/${studentResultsTarget.collegeId}/upload-excel`,
        { method: 'POST', body: fd }
      );
      setExcelUploadSummary(res);
      pushToast(
        'success',
        `Result Excel applied: ${res.updatedCount} updated, ${res.createdCount} added${res.errors.length ? ` (${res.errors.length} skipped)` : ''}.`
      );
      await loadStudentResults(studentResultsTarget.collegeId, studentResultsTarget.assessmentId);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setUploadingExcelResults(false);
    }
  };

  const handleSaveEditedMarks = async (
    resultId: string,
    sectionsList: Array<{
      sectionId: string;
      sectionNumber: number;
      sectionName: string;
      totalQuestions: number;
      attemptedQuestions: number;
      unattemptedQuestions: number;
      maxMarks: number;
      obtainedMarks: number;
    }>
  ) => {
    setSavingResultAction(resultId);
    try {
      if (sectionsList.length > 0 && Object.keys(editingSectionMarks).length > 0) {
        const updatedSections = sectionsList.map((s) => {
          const val = Number(editingSectionMarks[s.sectionId] ?? s.obtainedMarks);
          if (!Number.isFinite(val) || val < 0) {
            throw new Error(`Invalid marks for Section ${s.sectionNumber}`);
          }
          return { ...s, obtainedMarks: val };
        });
        await apiRequest(`/results/${resultId}`, {
          method: 'PATCH',
          body: JSON.stringify({ sectionResults: updatedSections }),
        });
      } else {
        const parsedMarks = Number(editingMarksValue);
        if (!Number.isFinite(parsedMarks) || parsedMarks < 0) {
          throw new Error('Enter a valid non-negative marks value');
        }
        await apiRequest(`/results/${resultId}`, {
          method: 'PATCH',
          body: JSON.stringify({ obtainedMarks: parsedMarks }),
        });
      }
      pushToast('success', 'Student marks updated');
      setEditingResultId(null);
      setEditingSectionMarks({});
      if (studentResultsTarget) {
        await loadStudentResults(studentResultsTarget.collegeId, studentResultsTarget.assessmentId);
      }
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setSavingResultAction(null);
    }
  };

  const handleToggleSingleAcceptance = async (resultId: string, published: boolean) => {
    setSavingResultAction(resultId);
    try {
      await apiRequest(`/results/${resultId}/publish`, {
        method: 'POST',
        body: JSON.stringify({ published }),
      });
      pushToast('success', published ? 'Result accepted for student visibility' : 'Result hidden from student');
      if (studentResultsTarget) {
        await loadStudentResults(studentResultsTarget.collegeId, studentResultsTarget.assessmentId);
      }
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setSavingResultAction(null);
    }
  };

  const handleAcceptAllTargetResults = async (published: boolean) => {
    if (!studentResultsTarget) return;
    setAcceptingAllResults(true);
    try {
      const res = await apiRequest<{ updatedCount: number }>('/results/assessments/publish-all', {
        method: 'POST',
        body: JSON.stringify({
          collegeId: studentResultsTarget.collegeId,
          assessmentId: studentResultsTarget.assessmentId,
          published,
        }),
      });
      pushToast(
        'success',
        published
          ? `Result acceptance completed (${res.updatedCount} updated)`
          : `Results hidden from students (${res.updatedCount} updated)`
      );
      await loadStudentResults(studentResultsTarget.collegeId, studentResultsTarget.assessmentId);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setAcceptingAllResults(false);
    }
  };

  const handleClearStudentResult = async () => {
    if (!clearStudentResultTarget) return;
    setSavingResultAction(clearStudentResultTarget.id);
    try {
      await apiRequest(`/results/${clearStudentResultTarget.id}`, {
        method: 'DELETE',
      });
      pushToast('success', `Cleared attempt and result for ${clearStudentResultTarget.rollNumber}`);
      setClearStudentResultTarget(null);
      if (studentResultsTarget) {
        await loadStudentResults(studentResultsTarget.collegeId, studentResultsTarget.assessmentId);
      }
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setSavingResultAction(null);
    }
  };

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const [exRes, colRes] = await Promise.all([
        apiRequest<{ assessments: Array<Record<string, unknown>> }>(`/assessments?kind=${kind}`),
        apiRequest<{ colleges: CollegeCard[] }>('/colleges'),
      ]);
      setExams(exRes.assessments);
      setColleges(colRes.colleges);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [kind, pushToast]);

  const loadDetail = useCallback(
    async (id: string) => {
      try {
        const res = await apiRequest<{
          assessment: Record<string, unknown>;
          sections: Array<Record<string, unknown>>;
          questions: Array<Record<string, unknown>>;
          assignments: Array<Record<string, unknown>>;
        }>(`/assessments/${id}`);
        setExamDetail(res);
        if (res.sections.length > 0 && !targetSectionId) {
          setTargetSectionId(String(res.sections[0].id));
        }
      } catch (err) {
        pushToast('error', (err as Error).message);
      }
    },
    [targetSectionId, pushToast]
  );

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (activeExamId) void loadDetail(activeExamId);
  }, [activeExamId, loadDetail]);

  const handleCreateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { openingAt: _o, closingAt: _c, ...restForm } = examForm;
      const payload = {
        ...restForm,
        assessmentKind: kind,
      };
      if (editingExamId) {
        await apiRequest(`/assessments/${editingExamId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        pushToast('success', 'Exam updated successfully');
        setCreateOpen(false);
        setEditingExamId(null);
      } else {
        const res = await apiRequest<{ assessment: { id: string } }>('/assessments', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        pushToast('success', `${kind === 'general' ? 'General' : 'Technical'} Exam created`);
        setCreateOpen(false);
        setActiveExamId(res.assessment.id);
      }
      await loadList();
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const loadSectionForEdit = (s: Record<string, unknown>) => {
    setSectionForm({
      sectionNumber: Number(s.section_number ?? 1),
      sectionName: String(s.section_name ?? ''),
      sectionTopic: String(s.section_topic ?? ''),
      instructions: String(s.instructions ?? ''),
      questionCount: Number(s.question_count ?? 10),
      sectionMarks: Number(s.section_marks ?? 25),
      sectionNegativeMarks: Number(s.section_negative_marks ?? 0),
      sectionTimerMinutes:
        s.section_timer_minutes !== null && s.section_timer_minutes !== undefined
          ? String(s.section_timer_minutes)
          : '',
      hasOptionalTimer: Boolean(s.has_optional_timer),
      allowQuestionNavigation: s.allow_question_navigation !== false,
      allowQuestionReview: s.allow_question_review !== false,
      allowSectionSwitch: s.allow_section_switch !== false,
      autoSwitchToNext: s.auto_switch_to_next !== false,
      preventReturnToCompleted: Boolean(s.prevent_return_to_completed),
    });
  };

  const handleAddSection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeExamId) return;
    setSaving(true);
    try {
      const parsedTimer =
        sectionForm.sectionTimerMinutes !== '' && Number(sectionForm.sectionTimerMinutes) >= 1
          ? Math.round(Number(sectionForm.sectionTimerMinutes))
          : null;
      await apiRequest(`/assessments/${activeExamId}/sections`, {
        method: 'POST',
        body: JSON.stringify({
          ...sectionForm,
          sectionTimerMinutes: parsedTimer,
          hasOptionalTimer: Boolean(parsedTimer),
        }),
      });
      pushToast('success', `Section ${sectionForm.sectionNumber} saved`);
      setSectionForm((prev) => ({
        ...prev,
        sectionNumber: Math.min(10, prev.sectionNumber + 1),
        sectionName: `Section ${Math.min(10, prev.sectionNumber + 1)}`,
        sectionTimerMinutes: '',
      }));
      await loadDetail(activeExamId);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const resetQuestionForm = () => {
    setEditingQuestion(null);
    setRichExplanationMode(false);
    setRichOptionKeys({});
    setQForm((p) => ({
      ...p,
      questionText: '',
      formulaLatex: '',
      marks: '',
      individualTimerSeconds: '',
      explanation: '',
      acceptedTextAnswer: '',
      starterCode: '',
      sampleInput: '',
      sampleExpectedOutput: '',
      hiddenInput: '',
      hiddenExpectedOutput: '',
      options: [
        { optionKey: 'A', optionText: '', isCorrect: true },
        { optionKey: 'B', optionText: '', isCorrect: false },
        { optionKey: 'C', optionText: '', isCorrect: false },
        { optionKey: 'D', optionText: '', isCorrect: false },
      ],
    }));
  };

  const startEditQuestion = (aq: Record<string, unknown>) => {
    const qb = (aq.question_bank || {}) as Record<string, unknown>;
    const rawOpts = Array.isArray(qb.question_options)
      ? (qb.question_options as Array<Record<string, unknown>>)
      : [];
    const sortedOpts = [...rawOpts].sort(
      (a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0)
    );
    const correctObj = (qb.correct_answer || {}) as Record<string, unknown>;
    const sampleCases = Array.isArray(qb.sample_test_cases)
      ? (qb.sample_test_cases as Array<Record<string, unknown>>)
      : [];
    const hiddenCases = Array.isArray(qb.hidden_test_cases)
      ? (qb.hidden_test_cases as Array<Record<string, unknown>>)
      : [];

    setEditingQuestion({
      questionId: String(qb.id),
      assessmentQuestionId: String(aq.id),
    });
    if (aq.section_id) setTargetSectionId(String(aq.section_id));
    setShowQuestionEditor(true);
    setRichExplanationMode(false);
    setRichOptionKeys({});

    setQForm({
      type: String(
        (kind === 'general' ? qb.general_type : qb.technical_type) ||
          (kind === 'general' ? 'multiple_choice' : 'write_code')
      ),
      questionText: String(qb.question_text || ''),
      formulaLatex: String(qb.formula_latex || ''),
      marks: qb.marks !== null && qb.marks !== undefined ? String(qb.marks) : '',
      negativeMarks: Number(qb.negative_marks ?? 0),
      individualTimerSeconds:
        qb.individual_timer_seconds !== null && qb.individual_timer_seconds !== undefined
          ? String(qb.individual_timer_seconds)
          : '',
      explanation: String(qb.explanation || ''),
      requiresManualGrading: Boolean(qb.requires_manual_grading),
      programmingLanguage: String(qb.programming_language || 'python'),
      starterCode: String(qb.starter_code || ''),
      sampleInput: String(sampleCases[0]?.input || ''),
      sampleExpectedOutput: String(sampleCases[0]?.expectedOutput || ''),
      sampleSqlSetup: String(sampleCases[0]?.sqlSetup || ''),
      hiddenInput: String(hiddenCases[0]?.input || ''),
      hiddenExpectedOutput: String(hiddenCases[0]?.expectedOutput || ''),
      acceptedTextAnswer: String(correctObj.text || ''),
      options:
        sortedOpts.length >= 2
          ? sortedOpts.map((o, i) => ({
              optionKey: String(o.option_key || String.fromCharCode(65 + i)),
              optionText: String(o.option_text || ''),
              isCorrect: Boolean(o.is_correct),
            }))
          : [
              { optionKey: 'A', optionText: '', isCorrect: true },
              { optionKey: 'B', optionText: '', isCorrect: false },
              { optionKey: 'C', optionText: '', isCorrect: false },
              { optionKey: 'D', optionText: '', isCorrect: false },
            ],
    });

    requestAnimationFrame(() => {
      questionCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const handleAddQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeExamId || !targetSectionId) {
      pushToast('error', 'Create/select a section first.');
      return;
    }
    const hasRichQuestion =
      Boolean(stripHtmlToText(qForm.questionText)) ||
      /<(img|table|pre|video|audio|iframe)|data-latex/i.test(qForm.questionText);
    if (!hasRichQuestion) {
      setShowQuestionEditor(true);
      pushToast('error', 'Please enter question content.');
      return;
    }
    setSaving(true);
    try {
      const isOptionType = [
        'multiple_choice', 'multiple_select', 'true_false', 'tech_multiple_choice', 'tech_multiple_select',
      ].includes(qForm.type);
      const isCodeType = ['write_code', 'sql_query', 'code_completion', 'debugging'].includes(qForm.type);
      const isManual = ['essay', 'short_answer', 'definition', 'practical', 'case_study', 'labeling', 'configuration', 'network_diagram', 'troubleshooting', 'tech_short_explanation'].includes(qForm.type) || qForm.requiresManualGrading;

      const payload = {
        assessmentId: activeExamId,
        sectionId: targetSectionId,
        assessmentQuestionId: editingQuestion?.assessmentQuestionId,
        assessmentKind: kind,
        generalType: kind === 'general' ? qForm.type : null,
        technicalType: kind === 'technical' ? qForm.type : null,
        questionText: qForm.questionText,
        formulaLatex: qForm.formulaLatex || null,
        marks: qForm.marks === '' ? 1 : Number(qForm.marks),
        negativeMarks: qForm.negativeMarks,
        individualTimerSeconds:
          qForm.individualTimerSeconds !== '' && Number(qForm.individualTimerSeconds) >= 1
            ? Math.round(Number(qForm.individualTimerSeconds))
            : null,
        explanation: qForm.explanation || null,
        requiresManualGrading: isManual,
        correctAnswer: isOptionType
          ? { selectedKeys: qForm.options.filter((o) => o.isCorrect).map((o) => o.optionKey) }
          : { text: qForm.acceptedTextAnswer, acceptedAnswers: qForm.acceptedTextAnswer ? [qForm.acceptedTextAnswer] : [] },
        programmingLanguage: isCodeType ? qForm.programmingLanguage : null,
        starterCode: isCodeType ? qForm.starterCode : null,
        sampleTestCases: isCodeType && (qForm.sampleInput || qForm.sampleExpectedOutput)
          ? [{ input: qForm.sampleInput, expectedOutput: qForm.sampleExpectedOutput, sqlSetup: qForm.sampleSqlSetup || undefined }]
          : [],
        hiddenTestCases: isCodeType && qForm.hiddenExpectedOutput
          ? [{ input: qForm.hiddenInput, expectedOutput: qForm.hiddenExpectedOutput, sqlSetup: qForm.sampleSqlSetup || undefined }]
          : [],
        options: isOptionType
          ? qForm.options.filter((o) => Boolean(stripHtmlToText(o.optionText)) || /<(img|table|pre)|data-latex/i.test(o.optionText))
          : [],
      };

      if (editingQuestion) {
        await apiRequest(`/assessments/questions/${editingQuestion.questionId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        pushToast('success', 'Question updated successfully');
      } else {
        await apiRequest('/assessments/questions', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        pushToast('success', 'Question added to section & Question Bank');
      }
      resetQuestionForm();
      await loadDetail(activeExamId);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handlePublishStatus = async (status: 'published' | 'draft' | 'archived') => {
    if (!activeExamId) return;
    await apiRequest(`/assessments/${activeExamId}/status`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
    pushToast('success', `Exam status updated to ${status}`);
    await Promise.all([loadDetail(activeExamId), loadList()]);
  };

  const handleAssignExam = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetExamId = activeExamId || listAssignExamId;
    if (!targetExamId || !assignCollege) {
      pushToast('error', 'Select an exam and a college.');
      return;
    }
    setSaving(true);
    try {
      await apiRequest(`/assessments/${targetExamId}/assign`, {
        method: 'POST',
        body: JSON.stringify({
          collegeId: assignCollege.id,
          branchNames: assignBranches,
          sectionNames: assignSections,
          passOutYears: assignYears,
          openingAt: assignOpeningAt ? new Date(assignOpeningAt).toISOString() : null,
          closingAt: assignClosingAt ? new Date(assignClosingAt).toISOString() : null,
        }),
      });
      pushToast('success', `Assigned exam to ${assignCollege.name}`);
      setAssignCollege(null);
      await loadList();
      if (activeExamId) await loadDetail(activeExamId);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const typeOptions = kind === 'general' ? GENERAL_QUESTION_TYPES : TECHNICAL_QUESTION_TYPES;

  if (activeExamId && examDetail) {
    const assessment = examDetail.assessment;
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <Button size="sm" variant="outline" onClick={() => { setActiveExamId(null); setExamDetail(null); }}>
              Back to {kind === 'general' ? 'General' : 'Technical'} Exams
            </Button>
            <h2 className="text-xl font-bold text-[#0F1E3D] mt-2">{String(assessment.title)}</h2>
            <p className="text-xs text-slate-500">
              {String(assessment.subject_name)} • {String(assessment.total_duration_minutes)} mins • {String(assessment.total_marks)} marks
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone={assessment.status === 'published' ? 'green' : 'amber'}>{String(assessment.status)}</Badge>
            {assessment.status !== 'published' ? (
              <Button onClick={() => handlePublishStatus('published')}>
                <Send className="w-4 h-4" /> Publish Exam
              </Button>
            ) : (
              <Button variant="outline" onClick={() => handlePublishStatus('draft')}>
                Unpublish
              </Button>
            )}
            <Button variant="ghost" onClick={() => handlePublishStatus('archived')}>
              <Archive className="w-4 h-4 text-rose-600" />
            </Button>
          </div>
        </div>

        {/* Sections 1-10 & Question Builder */}
        <div className="grid grid-cols-1 gap-6">
          <div className="space-y-6">
            {/* Section Builder (1..10) */}
            <Card className="p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-violet-700" />
                  <h3 className="font-bold text-[#0F1E3D]">Sections (1 to 10)</h3>
                  <Badge tone="slate">{examDetail.sections.length}</Badge>
                </div>
                {examDetail.sections.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => sectionsScrollRef.current?.scrollBy({ left: -300, behavior: 'smooth' })}
                      aria-label="Scroll sections left"
                      className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => sectionsScrollRef.current?.scrollBy({ left: 300, behavior: 'smooth' })}
                      aria-label="Scroll sections right"
                      className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              <div
                ref={sectionsScrollRef}
                className="flex flex-nowrap gap-3 overflow-x-auto pb-2 snap-x snap-mandatory"
              >
                {examDetail.sections.map((s) => (
                  <div
                    key={String(s.id)}
                    onClick={() => setTargetSectionId(String(s.id))}
                    className={`shrink-0 w-[235px] sm:w-[295px] snap-start p-3 rounded-xl border cursor-pointer transition-all ${
                      targetSectionId === String(s.id)
                        ? 'border-violet-600 bg-violet-50/50'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex justify-between items-center gap-2">
                      <span className="text-xs font-bold text-violet-700">Section {String(s.section_number)}</span>
                      <div className="flex items-center gap-1.5">
                        <Badge>{s.section_timer_minutes ? `${String(s.section_timer_minutes)}m timer` : 'No timer'}</Badge>
                        <button
                          type="button"
                          title="Edit Section Timer & Permissions"
                          onClick={(e) => {
                            e.stopPropagation();
                            setTargetSectionId(String(s.id));
                            loadSectionForEdit(s);
                          }}
                          className="p-1 rounded-md border border-slate-200 bg-white text-slate-600 hover:text-violet-700 hover:border-violet-300 cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <p className="font-semibold text-sm text-[#0F1E3D] mt-1 truncate">{String(s.section_name)}</p>
                    <p className="text-[11px] text-slate-500 truncate">
                      Marks: {String(s.section_marks)} • Switch: {s.allow_section_switch !== false ? 'Yes' : 'No'} • Auto-next: {s.auto_switch_to_next ? 'Yes' : 'No'} • Lock: {s.prevent_return_to_completed ? 'Yes' : 'No'}
                    </p>
                  </div>
                ))}
              </div>

              <form onSubmit={handleAddSection} className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-100">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Section # (1-10)</label>
                  <input type="number" min={1} max={10} value={sectionForm.sectionNumber} onChange={(e) => setSectionForm({ ...sectionForm, sectionNumber: Number(e.target.value) })} className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm" />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Section Name</label>
                  <input required value={sectionForm.sectionName} onChange={(e) => setSectionForm({ ...sectionForm, sectionName: e.target.value })} placeholder="e.g., Quantitative Aptitude" className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm" />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Section Marks</label>
                  <input type="number" value={sectionForm.sectionMarks} onChange={(e) => setSectionForm({ ...sectionForm, sectionMarks: Number(e.target.value) })} className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm" />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">Section Timer (Minutes, optional)</label>
                  <input
                    type="number"
                    min={1}
                    placeholder="No section timer"
                    value={sectionForm.sectionTimerMinutes}
                    onChange={(e) => setSectionForm({ ...sectionForm, sectionTimerMinutes: e.target.value })}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div className="flex items-end">
                  <Button type="submit" size="sm" loading={saving} className="w-full">Save Section</Button>
                </div>
                <div className="sm:col-span-3 flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-700 pt-1">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sectionForm.allowSectionSwitch}
                      onChange={(e) => setSectionForm({ ...sectionForm, allowSectionSwitch: e.target.checked })}
                    />
                    Allow Section Switching
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sectionForm.autoSwitchToNext}
                      onChange={(e) => setSectionForm({ ...sectionForm, autoSwitchToNext: e.target.checked })}
                    />
                    Auto-Switch to Next Section (when time ends)
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sectionForm.preventReturnToCompleted}
                      onChange={(e) => setSectionForm({ ...sectionForm, preventReturnToCompleted: e.target.checked })}
                    />
                    Prevent Returning to Completed Section
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sectionForm.allowQuestionNavigation}
                      onChange={(e) => setSectionForm({ ...sectionForm, allowQuestionNavigation: e.target.checked })}
                    />
                    Allow Question Palette / Previous
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={sectionForm.allowQuestionReview}
                      onChange={(e) => setSectionForm({ ...sectionForm, allowQuestionReview: e.target.checked })}
                    />
                    Allow Mark for Review
                  </label>
                </div>
              </form>
            </Card>

            {/* Create / Edit Question */}
            <div ref={questionCardRef}>
            <Card className="p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <h3 className="text-xl font-bold text-[#0F1E3D] tracking-tight">
                    {editingQuestion ? 'Edit Question' : 'Create New Question'}
                  </h3>
                  {editingQuestion && <Badge tone="purple">Editing</Badge>}
                </div>
                <div className="flex items-center gap-2">
                  {kind === 'technical' && (
                    <Badge tone="purple">Technical Sandbox Enabled</Badge>
                  )}
                  {editingQuestion && (
                    <Button type="button" size="sm" variant="outline" onClick={resetQuestionForm}>
                      Cancel Edit
                    </Button>
                  )}
                </div>
              </div>

              <form onSubmit={handleAddQuestion} className="space-y-5">
                {/* Question Type Visual Cards + Right Column (Question Mark & Assign Section) */}
                {/* Question Type Visual Cards (Full-width single row) */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-2">
                    Question Type
                  </label>
                  <div className="flex flex-nowrap md:grid md:grid-cols-5 gap-2 overflow-x-auto pb-1">
                    {(kind === 'general'
                      ? [
                          { value: 'multiple_choice', title: 'Radio Button', sub: '(Single Choice)', icon: <CircleDot className="w-4 h-4" /> },
                          { value: 'multiple_select', title: 'Check Box', sub: '(Multiple Choice)', icon: <CheckSquare className="w-4 h-4" /> },
                          { value: 'true_false', title: 'True / False', sub: '(Binary Choice)', icon: <CheckCircle2 className="w-4 h-4" /> },
                          { value: 'fill_in_blank', title: 'Text Input', sub: '(Correct Text)', icon: <Type className="w-4 h-4" /> },
                          { value: 'essay', title: 'Essay / Desc', sub: '(Long Answer)', icon: <FileText className="w-4 h-4" /> },
                        ]
                      : [
                          { value: 'tech_multiple_choice', title: 'Radio Button', sub: '(Single Choice)', icon: <CircleDot className="w-4 h-4" /> },
                          { value: 'tech_multiple_select', title: 'Check Box', sub: '(Multiple Choice)', icon: <CheckSquare className="w-4 h-4" /> },
                          { value: 'write_code', title: 'Write Code', sub: '(Code Sandbox)', icon: <Code2 className="w-4 h-4" /> },
                          { value: 'sql_query', title: 'SQL Query', sub: '(Database SQL)', icon: <Database className="w-4 h-4" /> },
                          { value: 'code_tracing', title: 'Text Input', sub: '(Code Tracing)', icon: <Type className="w-4 h-4" /> },
                        ]
                    ).map((card) => {
                      const selected = qForm.type === card.value;
                      return (
                        <button
                          key={card.value}
                          type="button"
                          onClick={() => setQForm({ ...qForm, type: card.value })}
                          className={`relative shrink-0 min-w-[116px] md:min-w-0 flex flex-col items-center justify-center text-center px-2.5 py-2.5 rounded-xl transition-all cursor-pointer ${
                            selected
                              ? 'border-2 border-[#2563EB] bg-white shadow-sm'
                              : 'border border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <span
                            className={`absolute top-2 right-2 w-3.5 h-3.5 rounded-full flex items-center justify-center ${
                              selected
                                ? 'bg-[#2563EB] text-white'
                                : 'border border-slate-300 bg-white'
                            }`}
                          >
                            {selected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                          </span>
                          <span className={`mb-1.5 ${selected ? 'text-[#2563EB]' : 'text-slate-500'}`}>
                            {card.icon}
                          </span>
                          <span className="text-[11px] font-bold text-[#0F1E3D] leading-tight whitespace-nowrap">
                            {card.title}
                          </span>
                          <span className="text-[10px] text-slate-400 mt-0.5 leading-tight whitespace-nowrap">
                            {card.sub}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Next Single Line: Question Mark, Question Timer, Assign Section, All Formats */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Question Mark <span className="text-slate-400 font-normal">(Optional)</span>
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      placeholder="Optional (default 1)"
                      value={qForm.marks}
                      onChange={(e) => setQForm({ ...qForm, marks: e.target.value })}
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm font-medium bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Question Timer (sec) <span className="text-slate-400 font-normal">(Optional)</span>
                    </label>
                    <input
                      type="number"
                      min="1"
                      placeholder="Optional (e.g. 60)"
                      value={qForm.individualTimerSeconds}
                      onChange={(e) =>
                        setQForm({ ...qForm, individualTimerSeconds: e.target.value })
                      }
                      className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Assign Section
                    </label>
                    <select
                      value={targetSectionId}
                      onChange={(e) => setTargetSectionId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                    >
                      {examDetail.sections.length === 0 ? (
                        <option value="">Create section first</option>
                      ) : (
                        examDetail.sections.map((s) => (
                          <option key={String(s.id)} value={String(s.id)}>
                            S{String(s.section_number)}: {String(s.section_name)}
                          </option>
                        ))
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      All Formats
                    </label>
                    <select
                      value={qForm.type}
                      onChange={(e) => setQForm({ ...qForm, type: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                    >
                      {typeOptions.map((t) => (
                        <option key={t.value} value={t.value}>{t.label}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Question (hidden by default; click to show compact Question Editor) */}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Question
                  </label>
                  {!showQuestionEditor ? (
                    <button
                      type="button"
                      onClick={() => setShowQuestionEditor(true)}
                      className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 hover:border-[#2563EB]/60 transition-colors text-left cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#0F1E3D]">Question Editor</p>
                        <p className="text-xs text-slate-500 truncate mt-0.5">
                          {stripHtmlToText(qForm.questionText) || 'Click to show Question Editor'}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2563EB] text-white text-xs font-semibold shrink-0">
                        <Eye className="w-3.5 h-3.5" /> Show
                      </span>
                    </button>
                  ) : (
                    <RichTextEditor
                      compact
                      label="Question Editor"
                      value={qForm.questionText}
                      onChange={(html) => setQForm({ ...qForm, questionText: html })}
                      placeholder="Compose your question with formatting, equations, tables, code, or media..."
                      autosaveKey={`q_${activeExamId}_${targetSectionId}`}
                      minHeight="120px"
                      onCollapse={() => setShowQuestionEditor(false)}
                    />
                  )}
                </div>

                {/* Description (Optional) */}
                <div>
                  {!richExplanationMode ? (
                    <div className="flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 focus-within:ring-2 focus-within:ring-[#2563EB]/30 focus-within:border-[#2563EB]">
                      <input
                        type="text"
                        value={stripHtmlToText(qForm.explanation)}
                        onChange={(e) => setQForm({ ...qForm, explanation: e.target.value })}
                        placeholder="Description (Optional)"
                        className="w-full text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none bg-transparent"
                      />
                      <button
                        type="button"
                        onClick={() => setRichExplanationMode(true)}
                        title="Open Rich Description Editor"
                        className="text-[11px] font-semibold text-violet-700 hover:underline shrink-0 cursor-pointer"
                      >
                        Rich Editor
                      </button>
                    </div>
                  ) : (
                    <RichTextEditor
                      compact
                      label="Description (Optional)"
                      value={qForm.explanation}
                      onChange={(html) => setQForm({ ...qForm, explanation: html })}
                      placeholder="Write step-by-step explanation, formulas, or solution code..."
                      autosaveKey={`exp_${activeExamId}_${targetSectionId}`}
                      minHeight="90px"
                      onCollapse={() => setRichExplanationMode(false)}
                    />
                  )}
                </div>

                {/* Options */}
                {['multiple_choice', 'multiple_select', 'true_false', 'tech_multiple_choice', 'tech_multiple_select'].includes(qForm.type) && (
                  <div className="space-y-3">
                    <label className="block text-xs font-semibold text-slate-700">
                      Options
                    </label>
                    <div className="space-y-2.5">
                      {qForm.options.map((opt, idx) => {
                        const isMulti = ['multiple_select', 'tech_multiple_select'].includes(qForm.type);
                        const isRichOpt = Boolean(richOptionKeys[opt.optionKey]);
                        return (
                          <div key={opt.optionKey} className="space-y-1.5">
                            <div className="flex items-center gap-2.5 sm:gap-3">
                              <GripVertical className="w-4 h-4 text-slate-300 shrink-0 hidden sm:block" />
                              <span
                                className={`w-4 h-4 shrink-0 border-2 ${
                                  isMulti ? 'rounded' : 'rounded-full'
                                } ${
                                  opt.isCorrect
                                    ? 'border-[#2563EB] bg-[#2563EB]/15'
                                    : 'border-slate-400 bg-white'
                                }`}
                              />
                              <div className="flex-1 min-w-0 flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 focus-within:border-[#2563EB] focus-within:ring-2 focus-within:ring-[#2563EB]/20">
                                <input
                                  type="text"
                                  value={stripHtmlToText(opt.optionText)}
                                  onChange={(e) => {
                                    const next = [...qForm.options];
                                    next[idx].optionText = e.target.value;
                                    setQForm({ ...qForm, options: next });
                                  }}
                                  placeholder={`Option ${opt.optionKey}`}
                                  className="w-full text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none bg-transparent"
                                />
                                <button
                                  type="button"
                                  title="Toggle Rich / Image / Math Editor for Option"
                                  onClick={() =>
                                    setRichOptionKeys((prev) => ({
                                      ...prev,
                                      [opt.optionKey]: !prev[opt.optionKey],
                                    }))
                                  }
                                  className="text-slate-400 hover:text-violet-700 shrink-0 cursor-pointer"
                                >
                                  <ImageIcon className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer shrink-0 select-none">
                                <input
                                  type="checkbox"
                                  checked={opt.isCorrect}
                                  onChange={(e) => {
                                    const next = [...qForm.options];
                                    if (!isMulti) {
                                      next.forEach((o, i) => {
                                        o.isCorrect = i === idx ? e.target.checked : false;
                                      });
                                    } else {
                                      next[idx].isCorrect = e.target.checked;
                                    }
                                    setQForm({ ...qForm, options: next });
                                  }}
                                  className="w-4 h-4 rounded accent-[#2563EB] cursor-pointer"
                                />
                                <span>Correct</span>
                              </label>

                              {qForm.options.length > 2 ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const next = qForm.options
                                      .filter((_, i) => i !== idx)
                                      .map((o, i) => ({ ...o, optionKey: String.fromCharCode(65 + i) }));
                                    setQForm({ ...qForm, options: next });
                                  }}
                                  title={`Remove Option ${opt.optionKey}`}
                                  className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                                >
                                  <X className="w-4 h-4" />
                                </button>
                              ) : (
                                <span className="w-6 shrink-0" />
                              )}
                            </div>

                            {isRichOpt && (
                              <div className="pl-7">
                                <RichTextEditor
                                  compact
                                  value={opt.optionText}
                                  onChange={(html) => {
                                    const next = [...qForm.options];
                                    next[idx].optionText = html;
                                    setQForm({ ...qForm, options: next });
                                  }}
                                  placeholder={`Compose Option ${opt.optionKey} with math or images...`}
                                  minHeight="72px"
                                />
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        const nextLetter = String.fromCharCode(65 + qForm.options.length);
                        setQForm({
                          ...qForm,
                          options: [...qForm.options, { optionKey: nextLetter, optionText: '', isCorrect: false }],
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Option
                    </button>
                  </div>
                )}

                {['fill_in_blank', 'calculation', 'tech_calculation', 'code_tracing', 'command_line'].includes(qForm.type) && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Expected Exact Answer (for Auto-Grading)</label>
                    <input value={qForm.acceptedTextAnswer} onChange={(e) => setQForm({ ...qForm, acceptedTextAnswer: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
                  </div>
                )}

                {kind === 'technical' && ['write_code', 'sql_query', 'code_completion', 'debugging'].includes(qForm.type) && (
                  <div className="space-y-3">
                    <label className="block text-xs font-semibold text-slate-700">Starter Code & Language</label>
                    <CodeEditor
                      language={qForm.programmingLanguage}
                      onLanguageChange={(l) => setQForm({ ...qForm, programmingLanguage: l })}
                      value={qForm.starterCode}
                      onChange={(val) => setQForm({ ...qForm, starterCode: val })}
                      height="160px"
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Sample Test Input / SQL Setup</label>
                        <textarea rows={2} value={qForm.sampleInput} onChange={(e) => setQForm({ ...qForm, sampleInput: e.target.value })} className="w-full px-3 py-1.5 rounded-lg border text-xs font-mono" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Sample Expected Output</label>
                        <textarea rows={2} value={qForm.sampleExpectedOutput} onChange={(e) => setQForm({ ...qForm, sampleExpectedOutput: e.target.value })} className="w-full px-3 py-1.5 rounded-lg border text-xs font-mono" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Hidden Test Input</label>
                        <textarea rows={2} value={qForm.hiddenInput} onChange={(e) => setQForm({ ...qForm, hiddenInput: e.target.value })} className="w-full px-3 py-1.5 rounded-lg border text-xs font-mono" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Hidden Expected Output</label>
                        <textarea rows={2} value={qForm.hiddenExpectedOutput} onChange={(e) => setQForm({ ...qForm, hiddenExpectedOutput: e.target.value })} className="w-full px-3 py-1.5 rounded-lg border text-xs font-mono" />
                      </div>
                    </div>
                  </div>
                )}

                <div className="flex justify-end gap-2">
                  {editingQuestion && (
                    <Button type="button" variant="outline" onClick={resetQuestionForm}>
                      Cancel
                    </Button>
                  )}
                  <Button type="submit" loading={saving}>
                    {editingQuestion ? (
                      <>
                        <Check className="w-4 h-4" /> Save Changes
                      </>
                    ) : (
                      <>
                        <Plus className="w-4 h-4" /> Add Question
                      </>
                    )}
                  </Button>
                </div>
              </form>
            </Card>
            </div>

            {/* Existing Questions List */}
            <Card className="p-5 space-y-3">
              <h3 className="font-bold text-[#0F1E3D]">Questions ({examDetail.questions.length})</h3>
              {examDetail.questions.map((aq, idx) => {
                const qb = aq.question_bank as Record<string, unknown>;
                const isEditingThis = editingQuestion?.assessmentQuestionId === String(aq.id);
                return (
                  <div
                    key={String(aq.id)}
                    className={`p-3 rounded-xl border flex justify-between gap-3 ${
                      isEditingThis
                        ? 'border-violet-500 bg-violet-50/40'
                        : 'border-slate-200'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <span className="text-xs font-bold text-violet-700">
                        Q{idx + 1} • {String(qb.general_type || qb.technical_type)} ({String(qb.marks)}m
                        {qb.individual_timer_seconds ? ` • ${String(qb.individual_timer_seconds)}s timer` : ''})
                      </span>
                      <RichTextContent html={String(qb.question_text)} className="text-sm mt-1" />
                    </div>
                    <div className="flex items-start gap-1 shrink-0">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => startEditQuestion(aq)}
                        title="Edit question"
                      >
                        <Pencil className="w-3.5 h-3.5" /> Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          if (isEditingThis) resetQuestionForm();
                          await apiRequest(`/assessments/${activeExamId}/questions/${String(aq.id)}`, { method: 'DELETE' });
                          void loadDetail(activeExamId);
                        }}
                        title="Delete question"
                      >
                        <Trash2 className="w-4 h-4 text-rose-600" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </Card>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h2 className="text-lg font-bold text-[#0F1E3D]">
            {kind === 'general' ? 'General Examination Builder' : 'Technical Examination Builder'}
          </h2>
          <p className="text-xs text-slate-500">
            Supports 1–10 sections, timers, negative marking, auto-submit, and college-wise assignment
          </p>
        </div>
        <Button
          onClick={() => {
            setEditingExamId(null);
            setExamForm({
              title: '',
              subjectName: '',
              topic: '',
              description: '',
              instructions: 'Read all instructions carefully before starting.',
              openingAt: new Date().toISOString().slice(0, 16),
              closingAt: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 16),
              totalDurationMinutes: 60,
              totalMarks: 100,
              passMarks: 40,
              negativeMarkingEnabled: false,
              negativeMarksPerQuestion: 0.25,
              maxAttempts: 1,
              randomQuestions: false,
              shuffleQuestions: false,
              shuffleOptions: false,
              autoSubmit: true,
              showCorrectAnswersAfterSubmit: true,
              openInNewTab: false,
            });
            setCreateOpen(true);
          }}
        >
          <Plus className="w-4 h-4" /> Create {kind === 'general' ? 'General' : 'Technical'} Exam
        </Button>
      </div>

      {loading ? (
        <PageLoader />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 sm:gap-6 min-w-0">
          {/* LEFT: Exams List */}
          <div className="space-y-4 min-w-0">
            {exams.length === 0 ? (
              <EmptyState
                icon={kind === 'technical' ? <Code2 className="w-6 h-6" /> : <CheckCircle2 className="w-6 h-6" />}
                title={`No ${kind === 'general' ? 'General' : 'Technical'} Exams Yet`}
                description="Create an exam, configure sections 1 to 10, add questions, and assign to colleges."
                action={<Button onClick={() => setCreateOpen(true)}><Plus className="w-4 h-4" /> Create Exam</Button>}
              />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-5 min-w-0">
                {exams.map((ex) => (
                  <NotchedCard
                    key={String(ex.id)}
                    tone="light"
                    cornerIcon={<ArrowUpRight className="w-5 h-5" />}
                    onCornerClick={() => setActiveExamId(String(ex.id))}
                    cornerTitle="Open Builder"
                    surfaceClassName="gap-4"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-2.5">
                        <CardChip />
                        <Badge tone={ex.status === 'published' ? 'green' : 'amber'}>{String(ex.status)}</Badge>
                      </div>
                      <h3 className="font-bold text-[#0F1E3D] text-base break-words">{String(ex.title)}</h3>
                      <p className="text-xs text-slate-500 mt-0.5 break-words">{String(ex.subject_name)} • {String(ex.total_duration_minutes)} mins • {String(ex.total_marks)} marks</p>
                      <p className="text-xs text-slate-500 mt-2">
                        Sections: {(ex.assessment_sections as unknown[])?.length ?? 0} • Colleges: {(ex.exam_assignments as unknown[])?.length ?? 0}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 pt-2.5 pr-14 border-t border-indigo-100">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          const toLocalInput = (iso: unknown) => {
                            const d = new Date(String(iso || Date.now()));
                            const offset = d.getTimezoneOffset() * 60000;
                            return new Date(d.getTime() - offset).toISOString().slice(0, 16);
                          };
                          setEditingExamId(String(ex.id));
                          setExamForm({
                            title: String(ex.title || ''),
                            subjectName: String(ex.subject_name || ''),
                            topic: String(ex.topic || ''),
                            description: String(ex.description || ''),
                            instructions: String(ex.instructions || 'Read all instructions carefully before starting.'),
                            openingAt: toLocalInput(ex.opening_at),
                            closingAt: toLocalInput(ex.closing_at),
                            totalDurationMinutes: Number(ex.total_duration_minutes || 60),
                            totalMarks: Number(ex.total_marks || 100),
                            passMarks: Number(ex.pass_marks || 40),
                            negativeMarkingEnabled: Boolean(ex.negative_marking_enabled),
                            negativeMarksPerQuestion: Number(ex.negative_marks_per_question ?? 0.25),
                            maxAttempts: Number(ex.max_attempts || 1),
                            randomQuestions: Boolean(ex.random_questions),
                            shuffleQuestions: Boolean(ex.shuffle_questions),
                            shuffleOptions: Boolean(ex.shuffle_options),
                            autoSubmit: Boolean(ex.auto_submit ?? true),
                            showCorrectAnswersAfterSubmit: Boolean(ex.show_correct_answers_after_submit ?? true),
                            openInNewTab: Boolean(ex.open_in_new_tab),
                          });
                          setCreateOpen(true);
                        }}
                      >
                        <Pencil className="w-3.5 h-3.5" /> Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setClearTarget({ id: String(ex.id), title: String(ex.title) })}
                      >
                        <Trash2 className="w-3.5 h-3.5 text-rose-600" /> Clear
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setActiveExamId(String(ex.id))}>
                        <Eye className="w-3.5 h-3.5 text-indigo-700" /> Open Builder
                      </Button>
                    </div>
                  </NotchedCard>
                ))}
              </div>
            )}
          </div>

          {/* RIGHT: College Cards (2x2 Grid) */}
          <div className="space-y-4 min-w-0">
              <h3 className="font-bold text-[#0F1E3D]">Assign Exam to Colleges</h3>
              {colleges.length === 0 ? (
                <Card className="p-4 text-xs text-slate-500">
                  No colleges created yet. Add colleges under Colleges & Students first.
                </Card>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 min-w-0">
                  {colleges.map((c) => {
                    const assignedExams = exams.filter((ex) =>
                      ((ex.exam_assignments as Array<{ college_id: string }>) || []).some((a) => a.college_id === c.id)
                    );
                    return (
                      <NotchedCard
                        key={c.id}
                        tone="light"
                        cornerIcon={<Plus className="w-5 h-5" />}
                        cornerDisabled={exams.length === 0}
                        cornerTitle={`Assign Exam to ${c.name}`}
                        onCornerClick={() => {
                          setListAssignExamId(exams[0] ? String(exams[0].id) : '');
                          setAssignOpeningAt(toLocalDatetime(new Date()));
                          setAssignClosingAt(toLocalDatetime(new Date(Date.now() + 7 * 86400000)));
                          setAssignCollege(c);
                          setAssignBranches([]);
                          setAssignSections([]);
                          setAssignYears([]);
                        }}
                        surfaceClassName="p-3.5 sm:p-4 space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <CardChip className="w-6 h-4 sm:w-8 sm:h-5" />
                          <Badge tone={assignedExams.length > 0 ? 'green' : 'slate'}>
                            {assignedExams.length} Assigned
                          </Badge>
                        </div>

                        <div className="flex items-center gap-2 min-w-0">
                          <School className="w-4 h-4 text-indigo-700 shrink-0" />
                          <div className="min-w-0">
                            <h4 className="font-semibold text-sm text-[#0F1E3D] truncate">{c.name}</h4>
                            <p className="text-[11px] text-slate-500 truncate">{c.course} • {c.totalStudents} students</p>
                          </div>
                        </div>

                        {assignedExams.length > 0 && (
                          <div className="space-y-1.5 pt-2 border-t border-indigo-100">
                            {assignedExams.map((ex) => {
                              const assignRow = ((ex.exam_assignments as Array<{ college_id: string; opening_at?: string | null; closing_at?: string | null }>) || []).find(
                                (a) => a.college_id === c.id
                              );
                              return (
                                <div
                                  key={String(ex.id)}
                                  role="button"
                                  tabIndex={0}
                                  title="Click to view & manage individual student results"
                                  onClick={() =>
                                    openStudentResults({
                                      collegeId: c.id,
                                      collegeName: c.name,
                                      assessmentId: String(ex.id),
                                      assessmentTitle: String(ex.title),
                                    })
                                  }
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      openStudentResults({
                                        collegeId: c.id,
                                        collegeName: c.name,
                                        assessmentId: String(ex.id),
                                        assessmentTitle: String(ex.title),
                                      });
                                    }
                                  }}
                                  className="text-xs bg-white/80 border border-slate-200/70 hover:border-violet-300 hover:bg-violet-50/30 transition-colors px-2.5 py-2 rounded-lg space-y-1 cursor-pointer"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-medium text-[#0F1E3D] truncate">{String(ex.title)}</span>
                                    <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                                      <button
                                        type="button"
                                        title="Open Builder"
                                        onClick={() => setActiveExamId(String(ex.id))}
                                        className="text-violet-700 hover:underline px-1 cursor-pointer"
                                      >
                                        Open
                                      </button>
                                      <button
                                        type="button"
                                        title="Download Excel Results"
                                        onClick={() =>
                                          void downloadProtectedFile(
                                            `/results/assessments/export?collegeId=${c.id}&assessmentId=${String(ex.id)}`,
                                            `${c.name}_${String(ex.title)}_results.xlsx`
                                          )
                                        }
                                        className="text-slate-600 hover:text-slate-900 px-1 cursor-pointer"
                                      >
                                        Excel
                                      </button>
                                      <button
                                        type="button"
                                        title="Remove Assignment"
                                        onClick={async () => {
                                          await apiRequest(`/assessments/${String(ex.id)}/assign/${c.id}`, { method: 'DELETE' });
                                          pushToast('success', 'Exam assignment removed');
                                          void loadList();
                                        }}
                                        className="text-rose-600 hover:text-rose-800 px-1 cursor-pointer"
                                      >
                                        Remove
                                      </button>
                                    </div>
                                  </div>
                                  {assignRow?.opening_at && assignRow?.closing_at && (
                                    <p className="text-[11px] text-slate-500">
                                      {new Date(assignRow.opening_at).toLocaleString()} → {new Date(assignRow.closing_at).toLocaleString()}
                                    </p>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        <div className="pt-1 pr-12 sm:pr-14">
                          <Button
                            size="sm"
                            variant="outline"
                            className="w-full"
                            disabled={exams.length === 0}
                            onClick={() => {
                              setListAssignExamId(exams[0] ? String(exams[0].id) : '');
                              setAssignOpeningAt(toLocalDatetime(new Date()));
                              setAssignClosingAt(toLocalDatetime(new Date(Date.now() + 7 * 86400000)));
                              setAssignCollege(c);
                              setAssignBranches([]);
                              setAssignSections([]);
                              setAssignYears([]);
                            }}
                          >
                            Assign Exam
                          </Button>
                        </div>
                      </NotchedCard>
                    );
                  })}
                </div>
              )}
            </div>
        </div>
      )}

      <Modal open={Boolean(assignCollege)} onClose={() => setAssignCollege(null)} title={`Assign Exam to ${assignCollege?.name}`}>
          {assignCollege && (
            <form onSubmit={handleAssignExam} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold mb-1">
                  Select {kind === 'general' ? 'General' : 'Technical'} Exam
                </label>
                <select
                  required
                  value={listAssignExamId}
                  onChange={(e) => setListAssignExamId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                >
                  {exams.map((ex) => (
                    <option key={String(ex.id)} value={String(ex.id)}>
                      {String(ex.title)} ({String(ex.subject_name)})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Exam Open Date & Time</label>
                  <input
                    type="datetime-local"
                    required
                    value={assignOpeningAt}
                    onChange={(e) => setAssignOpeningAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Exam Close Date & Time</label>
                  <input
                    type="datetime-local"
                    required
                    value={assignClosingAt}
                    onChange={(e) => setAssignClosingAt(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <p className="text-xs text-slate-500">Leave filters unchecked to assign to all students in {assignCollege.name}.</p>
              <div>
                <label className="block text-xs font-semibold mb-1">Branches</label>
                <div className="flex flex-wrap gap-2">
                  {assignCollege.branches.map((b) => (
                    <label key={b} className="text-xs bg-slate-100 px-2.5 py-1 rounded-lg inline-flex items-center gap-1">
                      <input type="checkbox" checked={assignBranches.includes(b)} onChange={(e) => setAssignBranches(e.target.checked ? [...assignBranches, b] : assignBranches.filter((x) => x !== b))} />
                      {b}
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Sections</label>
                <div className="flex flex-wrap gap-2">
                  {assignCollege.sections.map((s) => (
                    <label key={s} className="text-xs bg-slate-100 px-2.5 py-1 rounded-lg inline-flex items-center gap-1">
                      <input type="checkbox" checked={assignSections.includes(s)} onChange={(e) => setAssignSections(e.target.checked ? [...assignSections, s] : assignSections.filter((x) => x !== s))} />
                      {s}
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Pass-out Years</label>
                <div className="flex flex-wrap gap-2">
                  {assignCollege.passOutYears.map((y) => (
                    <label key={y} className="text-xs bg-slate-100 px-2.5 py-1 rounded-lg inline-flex items-center gap-1">
                      <input type="checkbox" checked={assignYears.includes(y)} onChange={(e) => setAssignYears(e.target.checked ? [...assignYears, y] : assignYears.filter((x) => x !== y))} />
                      {y}
                    </label>
                  ))}
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setAssignCollege(null)}>Cancel</Button>
                <Button type="submit" loading={saving}>Save Assignment</Button>
              </div>
            </form>
          )}
      </Modal>

      <Modal
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          setEditingExamId(null);
        }}
        title={`${editingExamId ? 'Edit' : 'Create'} ${kind === 'general' ? 'General' : 'Technical'} Exam`}
      >
        <form onSubmit={handleCreateExam} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold mb-1">Exam Name</label>
            <input required value={examForm.title} onChange={(e) => setExamForm({ ...examForm, title: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Subject</label>
            <input required value={examForm.subjectName} onChange={(e) => setExamForm({ ...examForm, subjectName: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Topic (Optional)</label>
            <input value={examForm.topic} onChange={(e) => setExamForm({ ...examForm, topic: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Total Duration (Minutes)</label>
            <input type="number" min={1} required value={examForm.totalDurationMinutes} onChange={(e) => setExamForm({ ...examForm, totalDurationMinutes: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm" />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">Total Marks / Pass Marks</label>
            <div className="flex gap-2">
              <input type="number" value={examForm.totalMarks} onChange={(e) => setExamForm({ ...examForm, totalMarks: Number(e.target.value) })} className="w-1/2 px-3 py-2 rounded-xl border border-slate-300 text-sm" />
              <input type="number" value={examForm.passMarks} onChange={(e) => setExamForm({ ...examForm, passMarks: Number(e.target.value) })} className="w-1/2 px-3 py-2 rounded-xl border border-slate-300 text-sm" />
            </div>
          </div>
          <div className="sm:col-span-2 flex flex-wrap gap-4 text-xs text-slate-700">
            <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={examForm.negativeMarkingEnabled} onChange={(e) => setExamForm({ ...examForm, negativeMarkingEnabled: e.target.checked })} /> Negative Marking</label>
            <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={examForm.shuffleQuestions} onChange={(e) => setExamForm({ ...examForm, shuffleQuestions: e.target.checked })} /> Shuffle Questions</label>
            <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={examForm.autoSubmit} onChange={(e) => setExamForm({ ...examForm, autoSubmit: e.target.checked })} /> Auto Submit</label>
            <label className="inline-flex items-center gap-1.5"><input type="checkbox" checked={examForm.showCorrectAnswersAfterSubmit} onChange={(e) => setExamForm({ ...examForm, showCorrectAnswersAfterSubmit: e.target.checked })} /> Show Correct Answers After Submit</label>
          </div>
          <div className="sm:col-span-2 flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setCreateOpen(false);
                setEditingExamId(null);
              }}
            >
              Cancel
            </Button>
            <Button type="submit" loading={saving}>{editingExamId ? 'Save Changes' : 'Create Exam'}</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(clearTarget)}
        title="Clear / Archive Exam"
        message={`Clear "${clearTarget?.title}" from active exams?`}
        confirmLabel="Clear Exam"
        loading={saving}
        onCancel={() => setClearTarget(null)}
        onConfirm={async () => {
          if (!clearTarget) return;
          setSaving(true);
          try {
            await apiRequest(`/assessments/${clearTarget.id}/status`, {
              method: 'POST',
              body: JSON.stringify({ status: 'archived' }),
            });
            pushToast('success', 'Exam cleared');
            setClearTarget(null);
            await loadList();
          } catch (err) {
            pushToast('error', (err as Error).message);
          } finally {
            setSaving(false);
          }
        }}
      />

      {/* Individual Student Results Modal (per Assigned Exam + College) */}
      <Modal
        open={Boolean(studentResultsTarget)}
        onClose={() => {
          setStudentResultsTarget(null);
          setEditingResultId(null);
          setExcelUploadSummary(null);
        }}
        title={
          studentResultsTarget
            ? `Student Results — ${studentResultsTarget.assessmentTitle} (${studentResultsTarget.collegeName})`
            : 'Student Results'
        }
        maxWidth="max-w-6xl"
      >
        {studentResultsTarget && (() => {
          const pendingCount = studentResults.filter((r) => !Boolean(r.published_to_student)).length;
          const acceptedCount = studentResults.length - pendingCount;
          type SecResRow = {
            sectionId: string;
            sectionNumber: number;
            sectionName: string;
            totalQuestions: number;
            attemptedQuestions: number;
            unattemptedQuestions: number;
            maxMarks: number;
            obtainedMarks: number;
            percentage: number;
          };

          const colMap = new Map<number, { sectionNumber: number; sectionName: string }>();
          for (const r of studentResults) {
            const list = Array.isArray(r.section_results) ? (r.section_results as SecResRow[]) : [];
            for (const s of list) {
              if (!colMap.has(s.sectionNumber)) {
                colMap.set(s.sectionNumber, { sectionNumber: s.sectionNumber, sectionName: s.sectionName });
              }
            }
          }
          if (colMap.size === 0) {
            const matchedExam = exams.find((e) => String(e.id) === studentResultsTarget.assessmentId);
            const fallbackSecs = Array.isArray(matchedExam?.assessment_sections)
              ? (matchedExam.assessment_sections as Array<{ section_number: number; section_name: string }>)
              : [];
            for (const fs of fallbackSecs) {
              colMap.set(fs.section_number, { sectionNumber: fs.section_number, sectionName: fs.section_name });
            }
          }
          const sectionCols = Array.from(colMap.values()).sort((a, b) => a.sectionNumber - b.sectionNumber);

          const sectionClassAverages = sectionCols.map((col) => {
            const samples = studentResults
              .map((r) =>
                (Array.isArray(r.section_results) ? (r.section_results as SecResRow[]) : []).find(
                  (s) => s.sectionNumber === col.sectionNumber
                )
              )
              .filter((x): x is SecResRow => Boolean(x));
            const avgPct =
              samples.length > 0
                ? Number((samples.reduce((sum, s) => sum + Number(s.percentage || 0), 0) / samples.length).toFixed(1))
                : 0;
            const maxMarks = samples[0]?.maxMarks ?? 0;
            return { ...col, avgPct, maxMarks, count: samples.length };
          });

          return (
            <div className="space-y-4">
              {/* Top Result Acceptance Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge tone="navy">{studentResults.length} Submitted</Badge>
                  <Badge tone="green">{acceptedCount} Accepted</Badge>
                  {pendingCount > 0 && <Badge tone="amber">{pendingCount} Pending Accept</Badge>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      void downloadProtectedFile(
                        `/results/assessments/${studentResultsTarget.assessmentId}/college/${studentResultsTarget.collegeId}/excel-template`,
                        `${studentResultsTarget.collegeName}_${studentResultsTarget.assessmentTitle}_marks_template.xlsx`
                      )
                    }
                  >
                    <Download className="w-4 h-4" /> Marks Template
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={studentResults.length === 0}
                    onClick={() =>
                      void downloadProtectedFile(
                        `/results/assessments/export?collegeId=${studentResultsTarget.collegeId}&assessmentId=${studentResultsTarget.assessmentId}`,
                        `${studentResultsTarget.collegeName}_${studentResultsTarget.assessmentTitle}_section_wise_results.xlsx`
                      )
                    }
                  >
                    <Download className="w-4 h-4" /> Save Section-Wise Results
                  </Button>
                  <Button
                    size="sm"
                    disabled={studentResults.length === 0 || pendingCount === 0}
                    loading={acceptingAllResults}
                    onClick={() => void handleAcceptAllTargetResults(true)}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {pendingCount > 0 ? `Result Acceptance (${pendingCount})` : 'All Results Accepted'}
                  </Button>
                  {acceptedCount > 0 && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={acceptingAllResults}
                      onClick={() => void handleAcceptAllTargetResults(false)}
                    >
                      Hide All
                    </Button>
                  )}
                </div>
              </div>

              {/* Result Excel Upload (Bulk Upload / Edit Marks) */}
              <div className="p-3.5 rounded-xl border border-indigo-100 bg-indigo-50/30 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-[#0F1E3D]">
                    Upload Result Excel File (Edit existing or import student marks)
                  </p>
                  {uploadingExcelResults && (
                    <span className="text-xs font-medium text-violet-700">Processing Excel...</span>
                  )}
                </div>
                <FileUploadButton
                  accept=".xlsx,.xls,.csv"
                  buttonLabel={uploadingExcelResults ? 'Uploading...' : 'Upload Result Excel'}
                  helperText="Columns: Roll Number, S1..Sn section marks (or Student Marks) — download Marks Template above"
                  onFilesSelected={(files) => {
                    if (files[0] && !uploadingExcelResults) {
                      void handleUploadResultsExcel(files[0]);
                    }
                  }}
                />
                {excelUploadSummary && (
                  <div className="text-xs bg-white border border-slate-200 rounded-lg p-2.5 space-y-1">
                    <p className="font-semibold text-[#0F1E3D]">
                      Updated: {excelUploadSummary.updatedCount} • Added: {excelUploadSummary.createdCount}
                      {excelUploadSummary.errors.length > 0 && ` • Skipped: ${excelUploadSummary.errors.length}`}
                    </p>
                    {excelUploadSummary.errors.length > 0 && (
                      <ul className="list-disc pl-4 text-rose-700 max-h-24 overflow-y-auto">
                        {excelUploadSummary.errors.map((err, i) => (
                          <li key={i}>
                            Row {err.row} ({err.rollNumber || 'N/A'}): {err.error}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>

              {loadingStudentResults ? (
                <PageLoader />
              ) : studentResults.length === 0 ? (
                <EmptyState
                  icon={<FileText className="w-6 h-6" />}
                  title="No Student Submissions Yet"
                  description="Students from this college have not submitted attempts for this exam yet."
                />
              ) : (
                <>
                  {sectionClassAverages.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5">
                      {sectionClassAverages.map((sc) => (
                        <div
                          key={sc.sectionNumber}
                          className="p-2.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-[11px] font-bold text-violet-700 truncate">
                              S{sc.sectionNumber}: {sc.sectionName}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              Max: {sc.maxMarks} • {sc.count} student(s)
                            </p>
                          </div>
                          <Badge tone="purple">{sc.avgPct}% avg</Badge>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-600">
                        <tr>
                          <th className="px-3.5 py-2.5">Roll No</th>
                          <th className="px-3.5 py-2.5">Student</th>
                          <th className="px-3.5 py-2.5">Branch / Sec</th>
                          {sectionCols.map((col) => (
                            <th key={col.sectionNumber} className="px-3 py-2.5 whitespace-nowrap text-violet-800">
                              S{col.sectionNumber}: {col.sectionName}
                            </th>
                          ))}
                          <th className="px-3.5 py-2.5">Total Marks</th>
                          <th className="px-3.5 py-2.5">%</th>
                          <th className="px-3.5 py-2.5">Status</th>
                          <th className="px-3.5 py-2.5">Acceptance</th>
                          <th className="px-3.5 py-2.5 text-right">Edit | Clear</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {studentResults.map((r) => {
                          const resultId = String(r.id);
                          const st = (r.students || {}) as {
                            roll_number?: string;
                            student_name?: string;
                            branch_name?: string;
                            section_name?: string;
                          };
                          const rowSections = Array.isArray(r.section_results) ? (r.section_results as SecResRow[]) : [];
                          const isAccepted = Boolean(r.published_to_student);
                          const isEditing = editingResultId === resultId;
                          const busy = savingResultAction === resultId;

                          return (
                            <tr key={resultId} className="hover:bg-slate-50/70">
                              <td className="px-3.5 py-2.5 font-semibold text-[#0F1E3D]">
                                {st.roll_number || '—'}
                              </td>
                              <td className="px-3.5 py-2.5">{st.student_name || '—'}</td>
                              <td className="px-3.5 py-2.5 text-xs text-slate-500">
                                {st.branch_name || '—'} • {st.section_name || '—'}
                              </td>
                              {sectionCols.map((col) => {
                                const secItem = rowSections.find((s) => s.sectionNumber === col.sectionNumber);
                                return (
                                  <td key={col.sectionNumber} className="px-3 py-2.5 whitespace-nowrap">
                                    {!secItem ? (
                                      <span className="text-xs text-slate-400">—</span>
                                    ) : isEditing ? (
                                      <div className="flex items-center gap-1">
                                        <input
                                          type="number"
                                          min={0}
                                          step="0.5"
                                          max={secItem.maxMarks || 1000}
                                          value={editingSectionMarks[secItem.sectionId] ?? String(secItem.obtainedMarks)}
                                          onChange={(e) =>
                                            setEditingSectionMarks((prev) => ({
                                              ...prev,
                                              [secItem.sectionId]: e.target.value,
                                            }))
                                          }
                                          className="w-16 px-2 py-1 rounded-lg border border-violet-400 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-violet-200"
                                        />
                                        <span className="text-[11px] text-slate-400">/ {secItem.maxMarks}</span>
                                      </div>
                                    ) : (
                                      <div>
                                        <span className="font-semibold text-[#0F1E3D] text-xs sm:text-sm">
                                          {secItem.obtainedMarks} / {secItem.maxMarks}
                                        </span>
                                        <div className="text-[10px] text-slate-500">
                                          {secItem.percentage}% • {secItem.attemptedQuestions}/{secItem.totalQuestions} Qs
                                        </div>
                                      </div>
                                    )}
                                  </td>
                                );
                              })}
                              <td className="px-3.5 py-2.5 font-semibold whitespace-nowrap">
                                {isEditing && rowSections.length === 0 ? (
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="number"
                                      min={0}
                                      step="0.5"
                                      max={Number(r.total_marks ?? 1000)}
                                      value={editingMarksValue}
                                      onChange={(e) => setEditingMarksValue(e.target.value)}
                                      className="w-20 px-2 py-1 rounded-lg border border-violet-400 text-sm focus:outline-none focus:ring-2 focus:ring-violet-200"
                                    />
                                    <span className="text-xs text-slate-400">/ {String(r.total_marks)}</span>
                                  </div>
                                ) : (
                                  <>
                                    {String(r.obtained_marks)} / {String(r.total_marks)}
                                  </>
                                )}
                              </td>
                              <td className="px-3.5 py-2.5">{String(r.percentage)}%</td>
                              <td className="px-3.5 py-2.5">
                                <Badge tone={r.passed ? 'green' : 'red'}>{r.passed ? 'Pass' : 'Fail'}</Badge>
                              </td>
                              <td className="px-3.5 py-2.5">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleToggleSingleAcceptance(resultId, !isAccepted)}
                                  title={isAccepted ? 'Click to hide from student' : 'Click to accept & publish to student'}
                                  className="cursor-pointer disabled:opacity-50"
                                >
                                  <Badge tone={isAccepted ? 'green' : 'amber'}>
                                    {isAccepted ? 'Accepted' : 'Pending'}
                                  </Badge>
                                </button>
                              </td>
                              <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                                {isEditing ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => void handleSaveEditedMarks(resultId, rowSections)}
                                      className="text-xs font-semibold text-emerald-700 hover:underline cursor-pointer disabled:opacity-50"
                                    >
                                      Save
                                    </button>
                                    <span className="text-slate-300">|</span>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => {
                                        setEditingResultId(null);
                                        setEditingSectionMarks({});
                                      }}
                                      className="text-xs text-slate-500 hover:underline cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <div className="inline-flex items-center gap-2 text-xs font-medium">
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => {
                                        setEditingResultId(resultId);
                                        setEditingMarksValue(String(r.obtained_marks ?? 0));
                                        const secMap: Record<string, string> = {};
                                        for (const s of rowSections) {
                                          secMap[s.sectionId] = String(s.obtainedMarks ?? 0);
                                        }
                                        setEditingSectionMarks(secMap);
                                      }}
                                      className="text-violet-700 hover:underline cursor-pointer disabled:opacity-50"
                                    >
                                      Edit
                                    </button>
                                    <span className="text-slate-300">|</span>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() =>
                                        setClearStudentResultTarget({
                                          id: resultId,
                                          studentName: st.student_name || 'Student',
                                          rollNumber: st.roll_number || '',
                                        })
                                      }
                                      className="text-rose-600 hover:underline cursor-pointer disabled:opacity-50"
                                    >
                                      Clear
                                    </button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          );
        })()}
      </Modal>

      <ConfirmDialog
        open={Boolean(clearStudentResultTarget)}
        title="Clear Student Result & Attempt"
        message={`Clear exam result and attempt for ${clearStudentResultTarget?.studentName} (${clearStudentResultTarget?.rollNumber})? The student will be able to take the exam again.`}
        confirmLabel="Clear Result"
        loading={Boolean(clearStudentResultTarget && savingResultAction === clearStudentResultTarget.id)}
        onCancel={() => setClearStudentResultTarget(null)}
        onConfirm={() => void handleClearStudentResult()}
      />
    </div>
  );
}
