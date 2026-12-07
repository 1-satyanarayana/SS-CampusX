import React from 'react';
import { Route, Routes } from 'react-router-dom';
import {
  LayoutDashboard,
  BookOpen,
  FileCheck2,
  Code2,
  BarChart3,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { PortalLayout, type NavItem } from '../../layouts/PortalLayout';
import { Badge, Card } from '../../components/ui/Primitives';
import { ExamBuilderShared } from '../../components/ExamBuilderShared';
import MaterialsPage from '../admin/MaterialsPage';
import ResultsPage from '../admin/ResultsPage';
import AdminSettingsPage from '../admin/AdminSettingsPage';

function StaffHome({ navItems }: { navItems: NavItem[] }) {
  const { user } = useAuth();
  const perms = user?.staffPermissions ?? {};
  const enabledList = Object.entries(perms)
    .filter(([k, v]) => v === true && !['id', 'staff_user_id', 'organization_id', 'updated_by'].includes(k))
    .map(([k]) => k.replace(/_/g, ' '));

  return (
    <PortalLayout portalTitle="Staff Portal" navItems={navItems}>
      <div className="space-y-6">
        <Card className="p-6 bg-gradient-to-r from-[#0F1E3D] to-[#2B1654] text-white border-0">
          <h2 className="text-xl font-bold">Welcome, {user?.profile?.full_name}</h2>
          <p className="text-xs text-slate-300 mt-1">
            Your portal capabilities are dynamically provisioned and enforced by your organization admin.
          </p>
        </Card>

        <Card className="p-6">
          <div className="flex items-center gap-2 mb-3">
            <ShieldCheck className="w-5 h-5 text-violet-700" />
            <h3 className="font-bold text-[#0F1E3D]">Active Permissions ({enabledList.length})</h3>
          </div>
          {enabledList.length === 0 ? (
            <p className="text-sm text-slate-500">No permissions are currently granted. Contact your Admin.</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {enabledList.map((label) => (
                <Badge key={label} tone="purple">
                  <span className="capitalize">{label}</span>
                </Badge>
              ))}
            </div>
          )}
        </Card>
      </div>
    </PortalLayout>
  );
}

export default function StaffPortal() {
  const { user } = useAuth();
  const perms = user?.staffPermissions ?? {};

  const navItems: NavItem[] = [
    { label: 'Overview', to: '/staff', icon: <LayoutDashboard className="w-4 h-4" /> },
  ];
  if (perms.manage_materials) {
    navItems.push({ label: 'Materials', to: '/staff/materials', icon: <BookOpen className="w-4 h-4" /> });
  }
  if (perms.create_exams || perms.edit_exams || perms.manage_questions || perms.assign_exams) {
    navItems.push({ label: 'General Exams', to: '/staff/general-exams', icon: <FileCheck2 className="w-4 h-4" /> });
    navItems.push({ label: 'Technical Exams', to: '/staff/technical-exams', icon: <Code2 className="w-4 h-4" /> });
  }
  if (perms.view_results || perms.grade_exams || perms.regrade_exams || perms.view_submissions) {
    navItems.push({ label: 'Results & Grading', to: '/staff/results', icon: <BarChart3 className="w-4 h-4" /> });
  }
  if (perms.manage_exam_settings || perms.toggle_open_new_tab || perms.toggle_auto_submit) {
    navItems.push({ label: 'Exam Settings', to: '/staff/settings', icon: <Settings className="w-4 h-4" /> });
  }

  return (
    <Routes>
      <Route index element={<StaffHome navItems={navItems} />} />
      <Route path="materials" element={<MaterialsPage />} />
      <Route
        path="general-exams"
        element={
          <PortalLayout portalTitle="Staff General Exams" navItems={navItems}>
            <ExamBuilderShared kind="general" />
          </PortalLayout>
        }
      />
      <Route
        path="technical-exams"
        element={
          <PortalLayout portalTitle="Staff Technical Exams" navItems={navItems}>
            <ExamBuilderShared kind="technical" />
          </PortalLayout>
        }
      />
      <Route path="results" element={<ResultsPage />} />
      <Route path="settings" element={<AdminSettingsPage />} />
    </Routes>
  );
}
