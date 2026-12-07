import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileCheck2, Play, RotateCcw, Eye, Radio, Clock, Code2 } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { PortalLayout } from '../../layouts/PortalLayout';
import { studentNav } from './StudentDashboard';
import { Badge, Button, CardChip, EmptyState, NotchedCard, PageLoader } from '../../components/ui/Primitives';
import { useToast } from '../../hooks/useToast';

interface StudentExamCard {
  id: string;
  title: string;
  assessment_kind: 'general' | 'technical';
  subject_name: string;
  totalQuestions: number;
  total_marks: number;
  total_duration_minutes: number;
  opening_at: string;
  closing_at: string;
  max_attempts: number;
  attemptsUsed: number;
  activeAttemptId: string | null;
  open_in_new_tab: boolean;
  windowState: 'live' | 'upcoming' | 'completed';
  latestResult?: { attempt_id: string; percentage: number; passed: boolean; published_to_student?: boolean } | null;
  pendingResultAcceptance?: boolean;
}

export default function StudentExamsPage() {
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const [exams, setExams] = useState<StudentExamCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterKind, setFilterKind] = useState<'all' | 'general' | 'technical'>('all');

  useEffect(() => {
    apiRequest<{ exams: StudentExamCard[] }>('/exam-engine/student/exams')
      .then((res) => setExams(res.exams))
      .catch((err) => pushToast('error', (err as Error).message))
      .finally(() => setLoading(false));
  }, [pushToast]);

  const filtered = filterKind === 'all' ? exams : exams.filter((e) => e.assessment_kind === filterKind);
  const liveExams = filtered.filter((e) => e.windowState === 'live');

  const launchExam = (exam: StudentExamCard) => {
    const path = `/student/exam-runner/${exam.id}`;
    if (exam.open_in_new_tab) {
      window.open(path, '_blank', 'noopener,noreferrer');
    } else {
      navigate(path);
    }
  };

  const renderSection = (title: string, icon: React.ReactNode, items: StudentExamCard[]) => {
    if (items.length === 0) return null;
    return (
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          {icon}
          <h3 className="font-bold text-[#0F1E3D]">{title} ({items.length})</h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4 min-w-0">
          {items.map((ex) => {
            const canLaunch = Boolean(ex.activeAttemptId) || (ex.windowState === 'live' && ex.attemptsUsed < ex.max_attempts);
            const hasPublishedResult = Boolean(ex.latestResult && ex.latestResult.published_to_student !== false);
            return (
              <NotchedCard
                key={ex.id}
                tone="light"
                cornerIcon={ex.activeAttemptId ? <RotateCcw className="w-4 h-4" /> : canLaunch ? <Play className="w-4 h-4" /> : hasPublishedResult ? <Eye className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
                onCornerClick={canLaunch ? () => launchExam(ex) : hasPublishedResult ? () => navigate('/student/results') : undefined}
                cornerTitle={ex.activeAttemptId ? 'Resume Exam' : canLaunch ? 'Start Exam' : hasPublishedResult ? 'View Result' : ex.title}
                surfaceClassName="gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2 min-w-0">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap mb-2">
                        <CardChip />
                        <Badge tone={ex.assessment_kind === 'technical' ? 'purple' : 'navy'}>
                          {ex.assessment_kind === 'technical' ? 'Technical' : 'General'}
                        </Badge>
                        <Badge tone={ex.windowState === 'live' ? 'green' : ex.windowState === 'upcoming' ? 'amber' : 'slate'}>
                          {ex.windowState}
                        </Badge>
                      </div>
                      <h4 className="font-bold text-[#0F1E3D] text-base break-words">{ex.title}</h4>
                      <p className="text-xs text-slate-500">{ex.subject_name}</p>
                    </div>
                    <div className="text-right text-xs text-slate-500 shrink-0">
                      <p className="font-semibold text-[#0F1E3D]">{ex.totalQuestions} Qs • {ex.total_marks} Marks</p>
                      <p>{ex.total_duration_minutes} mins</p>
                    </div>
                  </div>
                  <div className="mt-3 text-xs text-slate-500 space-y-0.5">
                    <p>Opens: {new Date(ex.opening_at).toLocaleString()}</p>
                    <p>Closes: {new Date(ex.closing_at).toLocaleString()}</p>
                    <p>Attempts: {ex.attemptsUsed} / {ex.max_attempts}</p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-2.5 pr-14 border-t border-indigo-100">
                  {ex.activeAttemptId ? (
                    <Button size="sm" className="flex-1" onClick={() => launchExam(ex)}>
                      <RotateCcw className="w-4 h-4" /> Resume Exam
                    </Button>
                  ) : ex.windowState === 'live' && ex.attemptsUsed < ex.max_attempts ? (
                    <Button size="sm" className="flex-1" onClick={() => launchExam(ex)}>
                      <Play className="w-4 h-4" /> Start Exam
                    </Button>
                  ) : null}

                  {hasPublishedResult && ex.latestResult ? (
                    <Button size="sm" variant="outline" className="flex-1" onClick={() => navigate('/student/results')}>
                      <Eye className="w-4 h-4" /> View Result ({ex.latestResult.percentage}%)
                    </Button>
                  ) : ex.pendingResultAcceptance ? (
                    <Badge tone="amber">Submitted • Pending Admin Acceptance</Badge>
                  ) : null}
                </div>
              </NotchedCard>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <PortalLayout portalTitle="Examinations" navItems={studentNav}>
      <div className="space-y-6">
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={filterKind === 'all' ? 'primary' : 'outline'} onClick={() => setFilterKind('all')}>
            All Exams
          </Button>
          <Button size="sm" variant={filterKind === 'general' ? 'primary' : 'outline'} onClick={() => setFilterKind('general')}>
            <FileCheck2 className="w-3.5 h-3.5" /> General Exams
          </Button>
          <Button size="sm" variant={filterKind === 'technical' ? 'primary' : 'outline'} onClick={() => setFilterKind('technical')}>
            <Code2 className="w-3.5 h-3.5" /> Technical Exams
          </Button>
        </div>

        {loading ? (
          <PageLoader />
        ) : liveExams.length === 0 ? (
          <EmptyState
            icon={<FileCheck2 className="w-6 h-6" />}
            title="No Live Examinations Available"
            description="Currently active live examinations assigned to you will appear here."
          />
        ) : (
          <div className="space-y-8">
            {renderSection('Live Exams', <Radio className="w-5 h-5 text-emerald-600" />, liveExams)}
          </div>
        )}
      </div>
    </PortalLayout>
  );
}
