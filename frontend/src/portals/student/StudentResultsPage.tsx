import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, Award, CheckCircle2, Eye, Layers } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { PortalLayout } from '../../layouts/PortalLayout';
import { studentNav } from './StudentDashboard';
import { Badge, Button, Card, EmptyState, Modal, PageLoader, StatCard } from '../../components/ui/Primitives';
import { RichTextContent } from '../../components/RichTextContent';
import { useToast } from '../../hooks/useToast';

interface SectionResultRow {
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

interface StudentExamResultItem {
  id: string;
  source: string;
  attemptId: string | null;
  subject: string;
  examName: string;
  examDate: string;
  totalMarks: number;
  studentMarks: number;
  percentage: number;
  status: string;
  canReview: boolean;
  sectionResults?: SectionResultRow[];
}

interface SummaryResponse {
  analytics: {
    overallPercentage: number;
    totalExams: number;
    completedExams: number;
    averageScore: number;
    highestScore: number;
  };
  subjectPerformance: Array<{ subject: string; examsCount: number; averagePercentage: number }>;
  results: StudentExamResultItem[];
}

function SectionBreakdownTable({ rows, totalMarks, obtainedMarks, percentage }: {
  rows: SectionResultRow[];
  totalMarks: number;
  obtainedMarks: number;
  percentage: number;
}) {
  if (rows.length === 0) {
    return (
      <p className="text-xs text-slate-500 italic">
        No section-level breakdown available for this entry.
      </p>
    );
  }
  const totals = rows.reduce(
    (acc, r) => ({
      q: acc.q + r.totalQuestions,
      att: acc.att + r.attemptedQuestions,
      unatt: acc.unatt + r.unattemptedQuestions,
    }),
    { q: 0, att: 0, unatt: 0 }
  );

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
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
          {rows.map((s) => (
            <tr key={s.sectionId}>
              <td className="px-3 py-2 font-medium text-[#0F1E3D]">
                S{s.sectionNumber}: {s.sectionName}
              </td>
              <td className="px-3 py-2 text-center">{s.totalQuestions}</td>
              <td className="px-3 py-2 text-center font-semibold text-emerald-700">{s.attemptedQuestions}</td>
              <td className="px-3 py-2 text-center font-semibold text-amber-700">{s.unattemptedQuestions}</td>
              <td className="px-3 py-2 text-right font-semibold">
                {s.obtainedMarks} / {s.maxMarks}
              </td>
              <td className="px-3 py-2 text-right font-bold text-violet-700">{s.percentage}%</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="bg-slate-100/80 border-t-2 border-slate-200 font-bold text-[#0F1E3D]">
          <tr>
            <td className="px-3 py-2">Total</td>
            <td className="px-3 py-2 text-center">{totals.q}</td>
            <td className="px-3 py-2 text-center text-emerald-700">{totals.att}</td>
            <td className="px-3 py-2 text-center text-amber-700">{totals.unatt}</td>
            <td className="px-3 py-2 text-right">
              {obtainedMarks} / {totalMarks}
            </td>
            <td className="px-3 py-2 text-right text-violet-700">{percentage}%</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

export default function StudentResultsPage() {
  const { pushToast } = useToast();
  const [data, setData] = useState<SummaryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [reviewData, setReviewData] = useState<{
    questions: Array<Record<string, unknown>>;
    sectionResults: SectionResultRow[];
  } | null>(null);
  const [sectionModalTitle, setSectionModalTitle] = useState<string | null>(null);
  const [sectionModalItems, setSectionModalItems] = useState<StudentExamResultItem[]>([]);

  useEffect(() => {
    apiRequest<SummaryResponse>('/results/student/summary')
      .then(setData)
      .catch((err) => pushToast('error', (err as Error).message))
      .finally(() => setLoading(false));
  }, [pushToast]);

  const subjectLookup = useMemo(() => {
    const map = new Map<string, StudentExamResultItem[]>();
    for (const r of data?.results ?? []) {
      const list = map.get(r.subject) ?? [];
      list.push(r);
      map.set(r.subject, list);
    }
    return map;
  }, [data]);

  const openSubjectSectionResults = (subject: string) => {
    setSectionModalTitle(`${subject} — Section-Wise Results`);
    setSectionModalItems(subjectLookup.get(subject) ?? []);
  };

  const openExamSectionResults = (item: StudentExamResultItem) => {
    setSectionModalTitle(`${item.examName} — Section-Wise Results`);
    setSectionModalItems([item]);
  };

  const openReview = async (attemptId: string) => {
    try {
      const res = await apiRequest<{
        questions: Array<Record<string, unknown>>;
        sectionResults?: SectionResultRow[];
      }>(`/results/attempts/${attemptId}/review`);
      setReviewData({
        questions: res.questions,
        sectionResults: res.sectionResults ?? [],
      });
    } catch (err) {
      pushToast('error', (err as Error).message);
    }
  };

  return (
    <PortalLayout portalTitle="Performance & Results" navItems={studentNav}>
      {loading || !data ? (
        <PageLoader />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-4">
            <StatCard label="Overall %" value={`${data.analytics.overallPercentage}%`} icon={<BarChart3 className="w-5 h-5" />} accent="purple" />
            <StatCard label="Completed Exams" value={data.analytics.completedExams} icon={<CheckCircle2 className="w-5 h-5" />} accent="navy" />
            <StatCard label="Average Score" value={`${data.analytics.averageScore}%`} icon={<BarChart3 className="w-5 h-5" />} accent="emerald" />
            <StatCard label="Highest Score" value={`${data.analytics.highestScore}%`} icon={<Award className="w-5 h-5" />} accent="amber" />
          </div>

          {data.subjectPerformance.length > 0 && (
            <Card className="p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-bold text-[#0F1E3D]">Subject-Wise Performance</h3>
                <span className="text-xs text-slate-400">Click a card to view section-wise results</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {data.subjectPerformance.map((sp) => (
                  <button
                    key={sp.subject}
                    type="button"
                    onClick={() => openSubjectSectionResults(sp.subject)}
                    className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 hover:border-violet-400 hover:bg-violet-50/40 transition-colors text-left cursor-pointer group"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold text-sm text-[#0F1E3D] group-hover:text-violet-800">{sp.subject}</p>
                      <Layers className="w-3.5 h-3.5 text-slate-400 group-hover:text-violet-600" />
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">{sp.examsCount} assessment(s)</p>
                    <p className="text-lg font-bold text-violet-700 mt-1">{sp.averagePercentage}%</p>
                  </button>
                ))}
              </div>
            </Card>
          )}

          {data.results.length === 0 ? (
            <EmptyState
              icon={<BarChart3 className="w-6 h-6" />}
              title="No Results Published Yet"
              description="Your completed examinations and uploaded result cards will appear here."
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              {data.results.map((r) => (
                <div
                  key={r.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => openExamSectionResults(r)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openExamSectionResults(r);
                    }
                  }}
                  className="text-left cursor-pointer"
                >
                  <Card className="p-5 h-full flex flex-col justify-between gap-3 hover:border-violet-300 transition-colors">
                  <div className="flex justify-between items-start">
                    <div>
                      <Badge tone="navy">{r.subject}</Badge>
                      <h4 className="font-bold text-[#0F1E3D] mt-2">{r.examName}</h4>
                      <p className="text-xs text-slate-400">Date: {r.examDate}</p>
                    </div>
                    <Badge tone={r.status.toLowerCase() === 'pass' ? 'green' : 'red'}>{r.status}</Badge>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-sm">
                    <span>
                      Marks: <strong>{r.studentMarks} / {r.totalMarks}</strong> ({r.percentage}%)
                    </span>
                    <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                      <Button size="sm" variant="outline" onClick={() => openExamSectionResults(r)}>
                        <Layers className="w-3.5 h-3.5" /> Section Results
                      </Button>
                      {r.canReview && r.attemptId && (
                        <Button size="sm" variant="outline" onClick={() => openReview(r.attemptId!)}>
                          <Eye className="w-3.5 h-3.5" /> Review
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Section-Wise Results Modal */}
      <Modal
        open={Boolean(sectionModalTitle)}
        onClose={() => {
          setSectionModalTitle(null);
          setSectionModalItems([]);
        }}
        title={sectionModalTitle || 'Section-Wise Results'}
        maxWidth="max-w-3xl"
      >
        <div className="space-y-5">
          {sectionModalItems.map((item) => (
            <div key={item.id} className="space-y-2.5 p-4 rounded-xl bg-slate-50/70 border border-slate-200">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-bold text-sm text-[#0F1E3D]">{item.examName}</h4>
                  <p className="text-xs text-slate-500">
                    {item.subject} • {item.examDate}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={item.status.toLowerCase() === 'pass' ? 'green' : 'red'}>{item.status}</Badge>
                  <Badge tone="purple">
                    {item.studentMarks} / {item.totalMarks} ({item.percentage}%)
                  </Badge>
                </div>
              </div>
              <SectionBreakdownTable
                rows={item.sectionResults ?? []}
                totalMarks={item.totalMarks}
                obtainedMarks={item.studentMarks}
                percentage={item.percentage}
              />
            </div>
          ))}
        </div>
      </Modal>

      <Modal open={Boolean(reviewData)} onClose={() => setReviewData(null)} title="Question-Wise Review" maxWidth="max-w-3xl">
        {reviewData && (
          <div className="space-y-4">
            {reviewData.sectionResults.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Section-Wise Marks Breakdown
                </h4>
                <SectionBreakdownTable
                  rows={reviewData.sectionResults}
                  totalMarks={reviewData.sectionResults.reduce((sum, s) => sum + s.maxMarks, 0)}
                  obtainedMarks={reviewData.sectionResults.reduce((sum, s) => sum + s.obtainedMarks, 0)}
                  percentage={(() => {
                    const tot = reviewData.sectionResults.reduce((sum, s) => sum + s.maxMarks, 0);
                    const obt = reviewData.sectionResults.reduce((sum, s) => sum + s.obtainedMarks, 0);
                    return tot > 0 ? Number(((obt / tot) * 100).toFixed(2)) : 0;
                  })()}
                />
              </div>
            )}
            <div className="space-y-3">
              {reviewData.questions.map((q, idx) => (
                <div key={String(q.assessmentQuestionId)} className="p-3.5 rounded-xl border border-slate-200 space-y-1">
                  <div className="flex justify-between text-xs font-semibold">
                    <span className="text-violet-700">Question {idx + 1}</span>
                    <span>{String(q.marksAwarded)} / {String(q.marks)} marks</span>
                  </div>
                  <RichTextContent html={String(q.questionText)} className="text-sm font-medium text-[#0F1E3D]" />
                  {Boolean(q.correctAnswer) && (
                    <p className="text-xs text-emerald-700">Correct: {JSON.stringify(q.correctAnswer)}</p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </PortalLayout>
  );
}
