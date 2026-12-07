import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, Download, Search, CheckCircle2, RefreshCw } from 'lucide-react';
import { apiRequest, downloadProtectedFile } from '../../services/api';
import { PortalLayout } from '../../layouts/PortalLayout';
import { adminNav } from './AdminDashboard';
import { Badge, Button, Card, EmptyState, Modal, PageLoader } from '../../components/ui/Primitives';
import { RichTextContent } from '../../components/RichTextContent';
import { useToast } from '../../hooks/useToast';
import type { CollegeCard } from '../../types';

export default function ResultsPage() {
  const { pushToast } = useToast();
  const [colleges, setColleges] = useState<CollegeCard[]>([]);
  const [results, setResults] = useState<Array<Record<string, unknown>>>([]);
  const [pendingManual, setPendingManual] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);

  const [collegeId, setCollegeId] = useState('');
  const [rollSearch, setRollSearch] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');

  const [reviewData, setReviewData] = useState<{
    result: Record<string, unknown>;
    sectionResults?: Array<{
      sectionId: string;
      sectionNumber: number;
      sectionName: string;
      totalQuestions: number;
      attemptedQuestions: number;
      unattemptedQuestions: number;
      maxMarks: number;
      obtainedMarks: number;
      percentage: number;
    }>;
    questions: Array<Record<string, unknown>>;
  } | null>(null);
  const [gradingMarks, setGradingMarks] = useState<Record<string, number>>({});
  const [gradingFeedback, setGradingFeedback] = useState<Record<string, string>>({});
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [bulkPublishing, setBulkPublishing] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (collegeId) params.set('collegeId', collegeId);
      if (rollSearch) params.set('rollNumber', rollSearch);
      if (branchFilter) params.set('branch', branchFilter);
      params.set('sort', sortOrder);

      const [colRes, resRes, mgRes] = await Promise.all([
        apiRequest<{ colleges: CollegeCard[] }>('/colleges'),
        apiRequest<{ results: Array<Record<string, unknown>> }>(`/results/assessments?${params.toString()}`),
        apiRequest<{ pending: Array<Record<string, unknown>> }>('/results/manual-grading/pending'),
      ]);
      setColleges(colRes.colleges);
      setResults(resRes.results);
      setPendingManual(mgRes.pending);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [collegeId, rollSearch, branchFilter, sortOrder, pushToast]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openIndividualReview = async (attemptId: string) => {
    try {
      const data = await apiRequest<{
        result: Record<string, unknown>;
        sectionResults?: Array<{
          sectionId: string;
          sectionNumber: number;
          sectionName: string;
          totalQuestions: number;
          attemptedQuestions: number;
          unattemptedQuestions: number;
          maxMarks: number;
          obtainedMarks: number;
          percentage: number;
        }>;
        questions: Array<Record<string, unknown>>;
      }>(`/results/attempts/${attemptId}/review`);
      setReviewData(data);
    } catch (err) {
      pushToast('error', (err as Error).message);
    }
  };

  const submitManualGrade = async (gradingId: string) => {
    try {
      await apiRequest(`/results/manual-grading/${gradingId}`, {
        method: 'POST',
        body: JSON.stringify({
          awardedMarks: gradingMarks[gradingId] ?? 0,
          feedback: gradingFeedback[gradingId] ?? '',
        }),
      });
      pushToast('success', 'Manual grade saved and student result recalculated');
      await loadData();
    } catch (err) {
      pushToast('error', (err as Error).message);
    }
  };

  const toggleResultPublish = async (resultId: string, published: boolean) => {
    setPublishingId(resultId);
    try {
      await apiRequest(`/results/${resultId}/publish`, {
        method: 'POST',
        body: JSON.stringify({ published }),
      });
      pushToast('success', published ? 'Result accepted and visible to student' : 'Result hidden from student');
      await loadData();
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setPublishingId(null);
    }
  };

  const acceptAllPending = async () => {
    setBulkPublishing(true);
    try {
      const res = await apiRequest<{ updatedCount: number }>('/results/assessments/publish-all', {
        method: 'POST',
        body: JSON.stringify({
          collegeId: collegeId || undefined,
          published: true,
        }),
      });
      pushToast('success', `Accepted ${res.updatedCount} pending result(s) for student visibility`);
      await loadData();
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setBulkPublishing(false);
    }
  };

  const pendingAcceptCount = results.filter((r) => !Boolean(r.published_to_student)).length;

  return (
    <PortalLayout portalTitle="Exam Results & Manual Grading" navItems={adminNav}>
      <div className="space-y-6">
        <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex lg:flex-wrap items-center gap-2.5 sm:gap-3 flex-1 w-full">
            <select
              value={collegeId}
              onChange={(e) => setCollegeId(e.target.value)}
              className="w-full lg:w-auto px-3 py-2 rounded-xl border border-slate-300 text-sm"
            >
              <option value="">All Colleges</option>
              {colleges.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <div className="relative w-full lg:w-auto">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                value={rollSearch}
                onChange={(e) => setRollSearch(e.target.value)}
                placeholder="Roll Number..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <input
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              placeholder="Branch..."
              className="w-full lg:w-36 px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <select
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value as 'asc' | 'desc')}
              className="w-full lg:w-auto px-3 py-2 rounded-xl border border-slate-300 text-sm"
            >
              <option value="desc">Marks: High to Low</option>
              <option value="asc">Marks: Low to High</option>
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {pendingAcceptCount > 0 && (
              <Button loading={bulkPublishing} onClick={() => void acceptAllPending()}>
                <CheckCircle2 className="w-4 h-4" /> Accept All Pending ({pendingAcceptCount})
              </Button>
            )}
            <Button
              variant="outline"
              onClick={() =>
                downloadProtectedFile(
                  `/results/assessments/export${collegeId ? `?collegeId=${collegeId}` : ''}`,
                  collegeId ? 'college_exam_results.xlsx' : 'complete_exam_results.xlsx'
                )
              }
            >
              <Download className="w-4 h-4" /> Save Section-Wise Excel
            </Button>
          </div>
        </Card>

        {pendingManual.length > 0 && (
          <Card className="p-5 border-amber-200 bg-amber-50/40 space-y-3">
            <h3 className="font-bold text-[#0F1E3D] text-sm">
              Pending Manual Grading Queue ({pendingManual.length})
            </h3>
            {pendingManual.map((mg) => {
              const id = String(mg.id);
              const resObj = mg.assessment_results as { students?: { roll_number: string; student_name: string }; assessments?: { title: string } };
              const ansObj = mg.student_exam_answers as { answer_payload?: Record<string, unknown>; code_submission?: string };
              const qText = (mg.assessment_questions as { question_bank?: { question_text: string } })?.question_bank?.question_text;
              return (
                <div key={id} className="p-4 rounded-xl bg-white border border-amber-200 space-y-2">
                  <div className="flex justify-between text-xs text-slate-500">
                    <span>
                      <strong>{resObj?.students?.roll_number}</strong> ({resObj?.students?.student_name}) • {resObj?.assessments?.title}
                    </span>
                    <Badge tone="amber">Max Marks: {String(mg.max_marks)}</Badge>
                  </div>
                  <p className="text-sm font-medium text-[#0F1E3D]">{qText}</p>
                  <div className="p-2.5 rounded-lg bg-slate-50 text-xs font-mono whitespace-pre-wrap">
                    {ansObj?.code_submission || JSON.stringify(ansObj?.answer_payload || {})}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={Number(mg.max_marks)}
                      placeholder="Marks"
                      value={gradingMarks[id] ?? ''}
                      onChange={(e) => setGradingMarks({ ...gradingMarks, [id]: Number(e.target.value) })}
                      className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm"
                    />
                    <input
                      placeholder="Feedback for student..."
                      value={gradingFeedback[id] ?? ''}
                      onChange={(e) => setGradingFeedback({ ...gradingFeedback, [id]: e.target.value })}
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-sm"
                    />
                    <Button size="sm" onClick={() => submitManualGrade(id)}>
                      <CheckCircle2 className="w-3.5 h-3.5" /> Save Grade
                    </Button>
                  </div>
                </div>
              );
            })}
          </Card>
        )}

        {loading ? (
          <PageLoader />
        ) : results.length === 0 ? (
          <EmptyState
            icon={<BarChart3 className="w-6 h-6" />}
            title="No Exam Results Found"
            description="Results appear automatically as students submit examinations."
          />
        ) : (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Roll No</th>
                    <th className="px-4 py-3">Student</th>
                    <th className="px-4 py-3">College / Branch</th>
                    <th className="px-4 py-3">Exam</th>
                    <th className="px-4 py-3">Marks</th>
                    <th className="px-4 py-3">%</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Visibility</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {results.map((r) => {
                    const st = r.students as { roll_number: string; student_name: string; branch_name: string; section_name: string; pass_out_year: number };
                    const ex = r.assessments as { title: string };
                    const col = r.colleges as { name: string };
                    const isAccepted = Boolean(r.published_to_student);
                    const resultId = String(r.id);
                    return (
                      <tr key={resultId} className="hover:bg-slate-50/60">
                        <td className="px-4 py-3 font-semibold text-[#0F1E3D]">{st.roll_number}</td>
                        <td className="px-4 py-3">{st.student_name}</td>
                        <td className="px-4 py-3 text-xs">{col.name} • {st.branch_name}-{st.section_name} ({st.pass_out_year})</td>
                        <td className="px-4 py-3">{ex.title}</td>
                        <td className="px-4 py-3 font-semibold">{String(r.obtained_marks)} / {String(r.total_marks)}</td>
                        <td className="px-4 py-3">{String(r.percentage)}%</td>
                        <td className="px-4 py-3">
                          <Badge tone={r.passed ? 'green' : 'red'}>{r.passed ? 'Pass' : 'Fail'}</Badge>
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={isAccepted ? 'green' : 'amber'}>
                            {isAccepted ? 'Accepted' : 'Pending Accept'}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                          {isAccepted ? (
                            <Button
                              size="sm"
                              variant="outline"
                              loading={publishingId === resultId}
                              onClick={() => void toggleResultPublish(resultId, false)}
                            >
                              Hide
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              loading={publishingId === resultId}
                              onClick={() => void toggleResultPublish(resultId, true)}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> Accept
                            </Button>
                          )}
                          <Button size="sm" variant="outline" onClick={() => openIndividualReview(String(r.attempt_id))}>
                            View Answers
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={async () => {
                              await apiRequest(`/results/attempts/${String(r.attempt_id)}/regrade`, { method: 'POST' });
                              pushToast('success', 'Attempt regraded');
                              void loadData();
                            }}
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>

      <Modal open={Boolean(reviewData)} onClose={() => setReviewData(null)} title="Question-Wise Answer Sheet" maxWidth="max-w-3xl">
        {reviewData && (
          <div className="space-y-4">
            {reviewData.sectionResults && reviewData.sectionResults.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-xs sm:text-sm text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Section</th>
                      <th className="px-3 py-2 text-center">Questions</th>
                      <th className="px-3 py-2 text-center">Attempted</th>
                      <th className="px-3 py-2 text-center">Unattempted</th>
                      <th className="px-3 py-2 text-right">Marks</th>
                      <th className="px-3 py-2 text-right">%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {reviewData.sectionResults.map((s) => (
                      <tr key={s.sectionId}>
                        <td className="px-3 py-2 font-medium text-[#0F1E3D]">S{s.sectionNumber}: {s.sectionName}</td>
                        <td className="px-3 py-2 text-center">{s.totalQuestions}</td>
                        <td className="px-3 py-2 text-center text-emerald-700 font-semibold">{s.attemptedQuestions}</td>
                        <td className="px-3 py-2 text-center text-amber-700 font-semibold">{s.unattemptedQuestions}</td>
                        <td className="px-3 py-2 text-right font-semibold">{s.obtainedMarks} / {s.maxMarks}</td>
                        <td className="px-3 py-2 text-right font-bold text-violet-700">{s.percentage}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {reviewData.questions.map((q, idx) => (
              <div key={String(q.assessmentQuestionId)} className="p-3.5 rounded-xl border border-slate-200 space-y-1.5">
                <div className="flex justify-between text-xs font-semibold">
                  <span className="text-violet-700">Question {idx + 1}</span>
                  <span>Awarded: {String(q.marksAwarded)} / {String(q.marks)}</span>
                </div>
                <RichTextContent html={String(q.questionText)} className="text-sm font-medium text-[#0F1E3D]" />
                <p className="text-xs text-slate-600">
                  Student Answer: <code>{String(q.codeSubmission || JSON.stringify(q.studentAnswer))}</code>
                </p>
                {Boolean(q.correctAnswer) && (
                  <p className="text-xs text-emerald-700">
                    Correct Answer: <code>{JSON.stringify(q.correctAnswer)}</code>
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </Modal>
    </PortalLayout>
  );
}
