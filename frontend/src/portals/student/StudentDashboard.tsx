import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  BookOpen,
  FileCheck2,
  BarChart3,
  Clock,
  CheckCircle2,
  Trophy,
  Megaphone,
  Radio,
  GraduationCap,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import { PortalLayout, type NavItem } from '../../layouts/PortalLayout';
import { Badge, Card, CardChip, NotchedCard, PageLoader, StatCard } from '../../components/ui/Primitives';

export const studentNav: NavItem[] = [
  { label: 'Dashboard', to: '/student', icon: <LayoutDashboard className="w-4 h-4" /> },
  { label: 'Materials', to: '/student/materials', icon: <BookOpen className="w-4 h-4" /> },
  { label: 'Exams', to: '/student/exams', icon: <FileCheck2 className="w-4 h-4" /> },
  { label: 'Results', to: '/student/results', icon: <BarChart3 className="w-4 h-4" /> },
];

export default function StudentDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({ availableExams: 0, liveExams: 0, completedExams: 0, pendingResults: 0, availableMaterials: 0 });
  const [announcements, setAnnouncements] = useState<Array<{ id: string; title: string; message: string; target_route: string }>>([]);
  const [toppers, setToppers] = useState<{ enabled: boolean; toppers: Array<{ rank: number; studentName: string; rollNumber: string; collegeName: string; percentage: number }> }>({ enabled: true, toppers: [] });

  useEffect(() => {
    Promise.all([
      apiRequest<{ exams: Array<{ windowState: string; latestResult?: { grading_status: string }; pendingResultAcceptance?: boolean }> }>('/exam-engine/student/exams'),
      apiRequest<{ materials: unknown[] }>('/materials'),
      apiRequest<{ announcements: Array<{ id: string; title: string; message: string; target_route: string }> }>('/settings'),
      apiRequest<{ enabled: boolean; toppers: Array<{ rank: number; studentName: string; rollNumber: string; collegeName: string; percentage: number }> }>('/results/student/toppers'),
    ])
      .then(([exRes, matRes, setRes, topRes]) => {
        const exams = exRes.exams ?? [];
        setStats({
          availableExams: exams.filter((e) => e.windowState !== 'completed').length,
          liveExams: exams.filter((e) => e.windowState === 'live').length,
          completedExams: exams.filter((e) => e.windowState === 'completed' || Boolean(e.latestResult) || Boolean(e.pendingResultAcceptance)).length,
          pendingResults: exams.filter((e) => e.pendingResultAcceptance || e.latestResult?.grading_status === 'manual_pending').length,
          availableMaterials: (matRes.materials ?? []).length,
        });
        setAnnouncements(setRes.announcements ?? []);
        setToppers(topRes);
      })
      .finally(() => setLoading(false));
  }, []);

  const st = user?.student;

  return (
    <PortalLayout portalTitle="Student Learning Portal" navItems={studentNav}>
      {loading ? (
        <PageLoader />
      ) : (
        <div className="space-y-6">
          {/* Student Header Identity Banner */}
          <NotchedCard
            tone="navy"
            cornerIcon={<GraduationCap className="w-5 h-5" />}
            onCornerClick={() => navigate('/student/exams')}
            cornerTitle="Go to My Exams"
            surfaceClassName="p-5 sm:p-6 shadow-lg"
          >
            <div className="flex flex-col items-start gap-2 pr-12 min-w-0">
              <div className="flex items-center gap-2.5 min-w-0 w-full">
                <CardChip className="w-8 h-5 shrink-0" />
                <h2 className="text-xl sm:text-2xl font-extrabold uppercase tracking-wider text-white truncate">
                  {st?.colleges?.name || user?.organization?.company_name}
                </h2>
              </div>

              <p className="text-sm sm:text-base text-white/90 truncate w-full">
                <span className="text-white/60 font-medium mr-2">Student Name:</span>
                <strong className="text-white font-semibold">{st?.student_name || user?.profile?.full_name || 'N/A'}</strong>
              </p>

              <p className="text-sm sm:text-base text-white/90 truncate w-full">
                <span className="text-white/60 font-medium mr-2">Roll Number:</span>
                <strong className="text-amber-300 font-semibold">{st?.roll_number || 'N/A'}</strong>
              </p>

              <p className="text-sm sm:text-base text-white/90 truncate w-full">
                <span className="text-white/60 font-medium mr-2">Branch - Section:</span>
                <strong className="text-white font-semibold uppercase">
                  {[st?.branch_name, st?.section_name].filter(Boolean).join(' - ') || 'N/A'}
                </strong>
              </p>
            </div>
          </NotchedCard>

          {/* Scrolling Exam Updates Ticker */}
          {announcements.length > 0 && (
            <div className="rounded-xl bg-violet-950 text-white px-4 py-2.5 flex items-center gap-3 overflow-hidden shadow-sm">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-violet-300 shrink-0">
                <Megaphone className="w-4 h-4" /> Updates
              </span>
              <div className="flex-1 overflow-hidden">
                <div className="animate-ticker gap-10">
                  {[...announcements, ...announcements].map((ann, idx) => (
                    <button
                      key={`${ann.id}-${idx}`}
                      onClick={() => navigate(ann.target_route || '/student/exams')}
                      className="text-xs hover:text-violet-300 transition-colors cursor-pointer mr-8"
                    >
                      <strong className="text-amber-300">{ann.title}:</strong> {ann.message}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* KPI Cards (4-col PC/Tablet, 2-col Mobile) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-4">
            <StatCard label="Live Exams" value={stats.liveExams} icon={<Radio className="w-5 h-5" />} accent="emerald" />
            <StatCard label="Available Exams" value={stats.availableExams} icon={<FileCheck2 className="w-5 h-5" />} accent="purple" />
            <StatCard label="Completed Exams" value={stats.completedExams} icon={<CheckCircle2 className="w-5 h-5" />} accent="navy" />
            <StatCard label="Pending Results" value={stats.pendingResults} icon={<Clock className="w-5 h-5" />} accent="amber" />
            <StatCard label="Materials" value={stats.availableMaterials} icon={<BookOpen className="w-5 h-5" />} accent="purple" />
          </div>

          {/* Exam Toppers Leaderboard */}
          {toppers.enabled && (
            <Card className="p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <Trophy className="w-5 h-5 text-amber-500" />
                  <h3 className="font-bold text-[#0F1E3D]">Exam Toppers</h3>
                </div>
                <Badge tone="purple">Published Results</Badge>
              </div>
              {toppers.toppers.length === 0 ? (
                <p className="text-sm text-slate-400 py-4 text-center">Toppers will appear once exams are evaluated.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {toppers.toppers.map((t) => (
                    <div key={`${t.rank}-${t.rollNumber}`} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/70 flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <span className="w-8 h-8 rounded-full bg-[#0F1E3D] text-white text-xs font-bold flex items-center justify-center">
                          #{t.rank}
                        </span>
                        <div>
                          <p className="text-sm font-semibold text-[#0F1E3D]">{t.studentName}</p>
                          <p className="text-[11px] text-slate-500">{t.rollNumber} • {t.collegeName}</p>
                        </div>
                      </div>
                      <span className="text-sm font-bold text-violet-700">{t.percentage}%</span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          )}
        </div>
      )}
    </PortalLayout>
  );
}
