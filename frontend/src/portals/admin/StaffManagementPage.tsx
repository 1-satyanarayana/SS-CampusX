import React, { useCallback, useEffect, useState } from 'react';
import { Users, Plus, KeyRound, ShieldOff, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { PortalLayout } from '../../layouts/PortalLayout';
import { adminNav } from './AdminDashboard';
import { Badge, Button, Card, EmptyState, Modal, PageLoader } from '../../components/ui/Primitives';
import { useToast } from '../../hooks/useToast';
import type { CollegeCard } from '../../types';

const EXAM_PERMISSION_FIELDS = [
  ['create_exams', 'Create Exams'],
  ['edit_exams', 'Edit Exams'],
  ['delete_exams', 'Delete Exams'],
  ['publish_exams', 'Publish Exams'],
  ['unpublish_exams', 'Unpublish Exams'],
  ['assign_exams', 'Assign Exams to Users or Groups'],
  ['set_exam_dates', 'Set Exam Dates'],
  ['set_time_limits', 'Set Time Limits'],
  ['set_attempt_limits', 'Set Attempt Limits'],
  ['manage_questions', 'Manage Questions'],
  ['manage_answer_keys', 'Manage Answer Keys'],
  ['set_grading_rules', 'Set Grading Rules'],
  ['set_pass_marks', 'Set Pass Marks'],
  ['view_submissions', 'View Submissions'],
  ['grade_exams', 'Grade Exams'],
  ['regrade_exams', 'Regrade Exams'],
  ['view_results', 'View Results'],
  ['export_results', 'Export Results'],
  ['grant_extra_time', 'Grant Extra Time'],
  ['grant_additional_attempts', 'Grant Additional Attempts'],
  ['override_exam_settings', 'Override Individual Exam Settings'],
  ['manage_accommodations', 'Manage Exam Accommodations'],
  ['archive_exams', 'Archive Exams'],
] as const;

const SETTINGS_PERMISSION_FIELDS = [
  ['manage_exam_settings', 'Manage Exam Settings'],
  ['change_lms_logo', 'Change LMS Logo'],
  ['manage_exam_tabs', 'Manage Exam Tabs'],
  ['toggle_open_new_tab', 'Enable / Disable Open in New Tab'],
  ['toggle_auto_submit', 'Enable / Disable Auto Submission'],
  ['configure_auto_submit_rules', 'Configure Auto Submit Rules'],
  ['manage_attempts', 'Manage Attempts'],
  ['manage_exam_access', 'Manage Exam Access'],
  ['manage_materials', 'Manage Study Materials'],
  ['view_students', 'View Students'],
] as const;

export default function StaffManagementPage() {
  const { pushToast } = useToast();
  const [staff, setStaff] = useState<Array<Record<string, unknown>>>([]);
  const [colleges, setColleges] = useState<CollegeCard[]>([]);
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [editingStaffId, setEditingStaffId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    staffName: '',
    email: '',
    phoneNumber: '',
    userId: '',
    password: '',
    assignedRole: 'Instructor',
    assignedCollegeIds: [] as string[],
    permissions: {} as Record<string, boolean>,
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, cRes] = await Promise.all([
        apiRequest<{ staff: Array<Record<string, unknown>> }>('/staff'),
        apiRequest<{ colleges: CollegeCard[] }>('/colleges'),
      ]);
      setStaff(sRes.staff);
      setColleges(cRes.colleges);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingStaffId) {
        await apiRequest(`/staff/${editingStaffId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            staffName: form.staffName,
            phoneNumber: form.phoneNumber,
            assignedRole: form.assignedRole,
            assignedCollegeIds: form.assignedCollegeIds,
            permissions: form.permissions,
          }),
        });
        pushToast('success', 'Staff permissions updated');
      } else {
        await apiRequest('/staff', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        pushToast('success', 'Staff account created with backend-enforced permissions');
      }
      setCreateOpen(false);
      setEditingStaffId(null);
      await loadAll();
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <PortalLayout portalTitle="Staff & Granular Permissions" navItems={adminNav}>
      <div className="space-y-6">
        <div className="flex justify-between items-center">
          <div>
            <h2 className="text-lg font-bold text-[#0F1E3D]">Staff Accounts</h2>
            <p className="text-xs text-slate-500">All permissions are enforced server-side and via Supabase RLS</p>
          </div>
          <Button
            onClick={() => {
              setEditingStaffId(null);
              setForm({
                staffName: '',
                email: '',
                phoneNumber: '',
                userId: '',
                password: '',
                assignedRole: 'Instructor',
                assignedCollegeIds: colleges[0] ? [colleges[0].id] : [],
                permissions: { view_students: true },
              });
              setCreateOpen(true);
            }}
          >
            <Plus className="w-4 h-4" /> Create Staff Account
          </Button>
        </div>

        {loading ? (
          <PageLoader />
        ) : staff.length === 0 ? (
          <EmptyState
            icon={<Users className="w-6 h-6" />}
            title="No Staff Accounts Created"
            description="Add staff members and independently toggle examination, grading, material, and settings permissions."
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-4 min-w-0">
            {staff.map((st) => {
              const profile = st.profiles as { full_name: string; email: string; phone?: string; status: string };
              const perms = (st.permissions || {}) as Record<string, boolean>;
              const activePermCount = Object.entries(perms).filter(([k, v]) => v === true && k !== 'id').length;
              const assignments = (st.assignments || []) as Array<{ college_id: string; colleges?: { name: string } }>;
              return (
                <Card key={String(st.user_id)} className="p-5 space-y-3">
                  <div className="flex justify-between items-start">
                    <div>
                      <h3 className="font-bold text-[#0F1E3D]">{profile.full_name}</h3>
                      <p className="text-xs text-slate-500">{profile.email} • ID: {String(st.staff_user_id)}</p>
                      <p className="text-xs text-violet-700 font-semibold mt-0.5">{String(st.assigned_role_title)}</p>
                    </div>
                    <Badge tone={profile.status === 'active' ? 'green' : 'red'}>{profile.status}</Badge>
                  </div>
                  <p className="text-xs text-slate-500">
                    Colleges: {assignments.map((a) => a.colleges?.name).filter(Boolean).join(', ') || 'None'} •{' '}
                    <strong>{activePermCount}</strong> permissions enabled
                  </p>
                  <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setEditingStaffId(String(st.user_id));
                        setForm({
                          staffName: profile.full_name,
                          email: profile.email,
                          phoneNumber: profile.phone || '',
                          userId: String(st.staff_user_id),
                          password: '',
                          assignedRole: String(st.assigned_role_title),
                          assignedCollegeIds: assignments.map((a) => a.college_id),
                          permissions: perms,
                        });
                        setCreateOpen(true);
                      }}
                    >
                      Edit Permissions
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        const res = await apiRequest<{ oneTimeTemporaryPassword: string }>(`/staff/${String(st.user_id)}/reset-password`, { method: 'POST' });
                        pushToast('success', `Temp password: ${res.oneTimeTemporaryPassword}`);
                      }}
                    >
                      <KeyRound className="w-3.5 h-3.5" /> Reset PW
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        const nextStatus = profile.status === 'active' ? 'suspended' : 'active';
                        await apiRequest(`/staff/${String(st.user_id)}`, {
                          method: 'PATCH',
                          body: JSON.stringify({ status: nextStatus }),
                        });
                        pushToast('success', `Staff ${nextStatus}`);
                        void loadAll();
                      }}
                    >
                      {profile.status === 'active' ? <ShieldOff className="w-3.5 h-3.5 text-amber-600" /> : <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />}
                      {profile.status === 'active' ? 'Suspend' : 'Activate'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={async () => {
                        await apiRequest(`/staff/${String(st.user_id)}/revoke-permissions`, { method: 'POST' });
                        pushToast('success', 'All permissions revoked');
                        void loadAll();
                      }}
                    >
                      Revoke All
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={editingStaffId ? 'Edit Staff & Permissions' : 'Create Staff Account'}
        maxWidth="max-w-4xl"
      >
        <form onSubmit={handleSaveStaff} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1">Staff Name</label>
              <input required value={form.staffName} onChange={(e) => setForm({ ...form, staffName: e.target.value })} className="w-full px-3 py-2 rounded-xl border text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Email</label>
              <input type="email" required disabled={Boolean(editingStaffId)} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full px-3 py-2 rounded-xl border text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Phone Number</label>
              <input required value={form.phoneNumber} onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })} className="w-full px-3 py-2 rounded-xl border text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">User ID</label>
              <input required disabled={Boolean(editingStaffId)} value={form.userId} onChange={(e) => setForm({ ...form, userId: e.target.value })} className="w-full px-3 py-2 rounded-xl border text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Assigned Role Title</label>
              <input required value={form.assignedRole} onChange={(e) => setForm({ ...form, assignedRole: e.target.value })} className="w-full px-3 py-2 rounded-xl border text-sm" />
            </div>
            {!editingStaffId && (
              <div>
                <label className="block text-xs font-semibold mb-1">Initial Password</label>
                <input type="password" minLength={8} required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="w-full px-3 py-2 rounded-xl border text-sm" />
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1.5">Assigned Colleges</label>
            <div className="flex flex-wrap gap-2">
              {colleges.map((c) => (
                <label key={c.id} className="inline-flex items-center gap-1.5 text-xs bg-slate-100 px-3 py-1.5 rounded-lg cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.assignedCollegeIds.includes(c.id)}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        assignedCollegeIds: e.target.checked
                          ? [...form.assignedCollegeIds, c.id]
                          : form.assignedCollegeIds.filter((id) => id !== c.id),
                      })
                    }
                  />
                  {c.name}
                </label>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
              <h4 className="font-bold text-xs uppercase text-[#0F1E3D]">Examination Permissions</h4>
              <div className="grid grid-cols-1 gap-1.5 max-h-64 overflow-y-auto">
                {EXAM_PERMISSION_FIELDS.map(([key, label]) => (
                  <label key={key} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(form.permissions[key])}
                      onChange={(e) =>
                        setForm({ ...form, permissions: { ...form.permissions, [key]: e.target.checked } })
                      }
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-2">
              <h4 className="font-bold text-xs uppercase text-[#0F1E3D]">Settings, Materials & Access Permissions</h4>
              <div className="grid grid-cols-1 gap-1.5 max-h-64 overflow-y-auto">
                {SETTINGS_PERMISSION_FIELDS.map(([key, label]) => (
                  <label key={key} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(form.permissions[key])}
                      onChange={(e) =>
                        setForm({ ...form, permissions: { ...form.permissions, [key]: e.target.checked } })
                      }
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Staff</Button>
          </div>
        </form>
      </Modal>
    </PortalLayout>
  );
}
