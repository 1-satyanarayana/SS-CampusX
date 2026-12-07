import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  Plus,
  Search,
  UserPlus,
  Users,
  Calendar,
  ShieldAlert,
  ShieldCheck,
  KeyRound,
  CreditCard,
  Archive,
  Pencil,
  Download,
} from 'lucide-react';
import { apiRequest, downloadProtectedFile } from '../../services/api';
import { PortalLayout } from '../../layouts/PortalLayout';
import { superHostNav } from './SuperHostDashboard';
import { Badge, Button, Card, ConfirmDialog, EmptyState, Modal, PageLoader } from '../../components/ui/Primitives';
import { useToast } from '../../hooks/useToast';

interface AdminOrgCard {
  id: string;
  company_name: string;
  company_logo_url?: string | null;
  contact_email: string;
  contact_phone?: string | null;
  student_limit: number;
  price_per_slot_monthly_paise?: number;
  base_monthly_subscription_paise?: number;
  status: string;
  studentsUsed: number;
  availableStudents: number;
  subscriptionComputedStatus: string;
  admin?: {
    id: string;
    full_name: string;
    email: string;
    phone?: string | null;
    status: string;
  } | null;
  subscription?: {
    id: string;
    plan_name: string;
    start_date: string;
    expiry_date: string;
    duration_months: number;
    status: string;
  } | null;
}

export default function AdminsManagement() {
  const { pushToast } = useToast();
  const [admins, setAdmins] = useState<AdminOrgCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const [selectedOrg, setSelectedOrg] = useState<AdminOrgCard | null>(null);
  const [editModal, setEditModal] = useState<'edit' | 'limit' | 'extend' | 'payments' | 'view' | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<AdminOrgCard | null>(null);
  const [orgPayments, setOrgPayments] = useState<Array<Record<string, unknown>>>([]);

  const [form, setForm] = useState({
    companyName: '',
    adminName: '',
    email: '',
    phoneNumber: '',
    setupMode: 'invite' as 'invite' | 'password',
    password: '',
    studentLimit: 5000,
    subscriptionStartDate: new Date().toISOString().slice(0, 10),
    subscriptionExpiryDate: new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10),
    subscriptionDurationMonths: 12,
    accountStatus: 'active' as 'active' | 'suspended' | 'pending_setup',
    pricePerStudentMonthlyInr: 12,
    monthlySubscriptionAmountInr: 0,
  });

  const [editLimit, setEditLimit] = useState(5000);
  const [extendMonths, setExtendMonths] = useState(6);
  const [editCompanyName, setEditCompanyName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editPricePerStudentInr, setEditPricePerStudentInr] = useState(12);
  const [editMonthlySubInr, setEditMonthlySubInr] = useState(0);

  const fetchAdmins = useCallback(async () => {
    setLoading(true);
    try {
      const qs = search ? `?search=${encodeURIComponent(search)}` : '';
      const res = await apiRequest<{ admins: AdminOrgCard[] }>(`/organizations/superhost/admins${qs}`);
      setAdmins(res.admins);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [search, pushToast]);

  useEffect(() => {
    void fetchAdmins();
  }, [fetchAdmins]);

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest<{ inviteLink?: string }>('/organizations/superhost/admins', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      pushToast(
        'success',
        res.inviteLink
          ? 'Admin account created! One-time setup link generated (copy from console/email).'
          : 'Admin account & organization created successfully.'
      );
      setCreateOpen(false);
      await fetchAdmins();
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handlePatchOrg = async (orgId: string, payload: Record<string, unknown>, msg: string) => {
    setSaving(true);
    try {
      await apiRequest(`/organizations/superhost/admins/${orgId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      pushToast('success', msg);
      setEditModal(null);
      await fetchAdmins();
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleResetPassword = async (org: AdminOrgCard) => {
    try {
      const res = await apiRequest<{ actionLink?: string; email: string }>(
        `/organizations/superhost/admins/${org.id}/reset-password`,
        { method: 'POST' }
      );
      if (res.actionLink) {
        await navigator.clipboard?.writeText(res.actionLink).catch(() => undefined);
      }
      pushToast('success', `Password reset link generated for ${res.email} (copied if supported).`);
    } catch (err) {
      pushToast('error', (err as Error).message);
    }
  };

  const openPayments = async (org: AdminOrgCard) => {
    setSelectedOrg(org);
    setEditModal('payments');
    try {
      const res = await apiRequest<{ payments: Array<Record<string, unknown>> }>(
        `/organizations/superhost/admins/${org.id}/payments`
      );
      setOrgPayments(res.payments);
    } catch (err) {
      pushToast('error', (err as Error).message);
    }
  };

  return (
    <PortalLayout portalTitle="Admin & Tenant Management" navItems={superHostNav}>
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search company or admin email..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 bg-white text-sm"
            />
          </div>
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4" /> Create Admin Account
          </Button>
        </div>

        {loading ? (
          <PageLoader />
        ) : admins.length === 0 ? (
          <EmptyState
            icon={<Building2 className="w-6 h-6" />}
            title="No Admin Organizations Yet"
            description="Create your first tenant organization and assign its Admin account, student limit, and subscription plan."
            action={
              <Button onClick={() => setCreateOpen(true)}>
                <UserPlus className="w-4 h-4" /> Create First Admin
              </Button>
            }
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 sm:gap-5 min-w-0">
            {admins.map((org) => {
              const pct = org.student_limit > 0 ? Math.min(100, Math.round((org.studentsUsed / org.student_limit) * 100)) : 0;
              const isExpired = org.subscriptionComputedStatus === 'expired';
              return (
                <Card key={org.id} className="p-5 flex flex-col justify-between gap-4">
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        {org.company_logo_url ? (
                          <img src={org.company_logo_url} alt={org.company_name} className="w-11 h-11 rounded-xl object-cover border" />
                        ) : (
                          <div className="w-11 h-11 rounded-xl bg-[#0F1E3D] text-white flex items-center justify-center font-bold">
                            {org.company_name.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div>
                          <h3 className="font-bold text-[#0F1E3D] text-base">{org.company_name}</h3>
                          <p className="text-xs text-slate-500">{org.admin?.email || org.contact_email}</p>
                          <p className="text-xs text-slate-400">{org.contact_phone || 'No phone'}</p>
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        <Badge tone={org.status === 'active' ? 'green' : org.status === 'suspended' ? 'red' : 'amber'}>
                          {org.status}
                        </Badge>
                        <Badge tone={isExpired ? 'red' : 'purple'}>
                          {isExpired ? 'Sub Expired' : 'Sub Active'}
                        </Badge>
                      </div>
                    </div>

                    <div className="mt-4 p-3.5 rounded-xl bg-slate-50 border border-slate-100 space-y-2">
                      <div className="flex justify-between text-xs font-medium text-slate-600">
                        <span>Student Limit: {org.student_limit.toLocaleString()}</span>
                        <span>Used: {org.studentsUsed.toLocaleString()}</span>
                        <span className="text-violet-700 font-semibold">Available: {org.availableStudents.toLocaleString()}</span>
                      </div>
                      <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                        <div className="h-full bg-violet-600 rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Subscription Expiry:{' '}
                        {org.subscription?.expiry_date
                          ? new Date(org.subscription.expiry_date).toLocaleDateString()
                          : 'N/A'}
                        {' • '}
                        Rate: ₹{((org.price_per_slot_monthly_paise ?? 1200) / 100)}/student/mo
                        {(org.base_monthly_subscription_paise ?? 0) > 0
                          ? ` + ₹${(org.base_monthly_subscription_paise ?? 0) / 100}/mo sub`
                          : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSelectedOrg(org);
                        setEditModal('view');
                      }}
                    >
                      View
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSelectedOrg(org);
                        setEditCompanyName(org.company_name);
                        setEditPhone(org.contact_phone || '');
                        setEditPricePerStudentInr((org.price_per_slot_monthly_paise ?? 1200) / 100);
                        setEditMonthlySubInr((org.base_monthly_subscription_paise ?? 0) / 100);
                        setEditModal('edit');
                      }}
                    >
                      <Pencil className="w-3.5 h-3.5" /> Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSelectedOrg(org);
                        setEditLimit(org.student_limit);
                        setEditModal('limit');
                      }}
                    >
                      <Users className="w-3.5 h-3.5" /> Limit
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSelectedOrg(org);
                        setExtendMonths(6);
                        setEditModal('extend');
                      }}
                    >
                      <Calendar className="w-3.5 h-3.5" /> Extend
                    </Button>
                    {org.status === 'active' ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handlePatchOrg(org.id, { status: 'suspended' }, 'Admin suspended')}
                      >
                        <ShieldAlert className="w-3.5 h-3.5 text-amber-600" /> Suspend
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handlePatchOrg(org.id, { status: 'active' }, 'Admin activated')}
                      >
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" /> Activate
                      </Button>
                    )}
                    <Button size="sm" variant="outline" onClick={() => handleResetPassword(org)}>
                      <KeyRound className="w-3.5 h-3.5" /> Reset PW
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => openPayments(org)}>
                      <CreditCard className="w-3.5 h-3.5" /> Payments
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        void downloadProtectedFile(
                          `/organizations/superhost/admins/${org.id}/export`,
                          `${org.company_name.replace(/[^a-zA-Z0-9_-]+/g, '_')}_admin_data.xlsx`
                        )
                      }
                    >
                      <Download className="w-3.5 h-3.5" /> Download Data
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setArchiveTarget(org)}>
                      <Archive className="w-3.5 h-3.5 text-rose-600" />
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      {/* Create Admin Account Modal */}
      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Admin Account & Organization">
        <form onSubmit={handleCreateAdmin} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold text-slate-700 mb-1">Company / Institution Name</label>
            <input
              required
              value={form.companyName}
              onChange={(e) => setForm({ ...form, companyName: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Admin Full Name</label>
            <input
              required
              value={form.adminName}
              onChange={(e) => setForm({ ...form, adminName: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Email ID</label>
            <input
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number</label>
            <input
              required
              value={form.phoneNumber}
              onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Student Limit</label>
            <input
              type="number"
              min={1}
              required
              value={form.studentLimit}
              onChange={(e) => setForm({ ...form, studentLimit: Number(e.target.value) })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Duration (Months)</label>
            <input
              type="number"
              min={1}
              required
              value={form.subscriptionDurationMonths}
              onChange={(e) => setForm({ ...form, subscriptionDurationMonths: Number(e.target.value) })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Start Date</label>
            <input
              type="date"
              required
              value={form.subscriptionStartDate}
              onChange={(e) => setForm({ ...form, subscriptionStartDate: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Expiry Date</label>
            <input
              type="date"
              required
              value={form.subscriptionExpiryDate}
              onChange={(e) => setForm({ ...form, subscriptionExpiryDate: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Price per Student / Month (₹)</label>
            <input
              type="number"
              min={0}
              step="0.01"
              required
              value={form.pricePerStudentMonthlyInr}
              onChange={(e) => setForm({ ...form, pricePerStudentMonthlyInr: Number(e.target.value) })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Monthly Subscription Amount (₹)</label>
            <input
              type="number"
              min={0}
              step="0.01"
              required
              value={form.monthlySubscriptionAmountInr}
              onChange={(e) => setForm({ ...form, monthlySubscriptionAmountInr: Number(e.target.value) })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Password Setup Mode</label>
            <select
              value={form.setupMode}
              onChange={(e) => setForm({ ...form, setupMode: e.target.value as 'invite' | 'password' })}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            >
              <option value="invite">Send Secure Invitation Link</option>
              <option value="password">Set Initial Password</option>
            </select>
          </div>
          {form.setupMode === 'password' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Initial Password</label>
              <input
                type="password"
                minLength={8}
                required
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          )}
          <div className="sm:col-span-2 flex justify-end gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={saving}>
              Create Organization
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit / Limit / Extend / View / Payments Modals */}
      <Modal
        open={Boolean(editModal && selectedOrg)}
        onClose={() => setEditModal(null)}
        title={
          editModal === 'limit'
            ? 'Increase / Update Student Limit'
            : editModal === 'extend'
              ? 'Extend Subscription'
              : editModal === 'payments'
                ? `Payments - ${selectedOrg?.company_name}`
                : editModal === 'view'
                  ? `Admin Overview - ${selectedOrg?.company_name}`
                  : 'Edit Admin Organization'
        }
      >
        {selectedOrg && editModal === 'limit' && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600">
              Current Students Used: <strong>{selectedOrg.studentsUsed}</strong>
            </p>
            <input
              type="number"
              min={selectedOrg.studentsUsed}
              value={editLimit}
              onChange={(e) => setEditLimit(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setEditModal(null)}>Cancel</Button>
              <Button
                loading={saving}
                onClick={() => handlePatchOrg(selectedOrg.id, { studentLimit: editLimit }, 'Student limit updated')}
              >
                Save Limit
              </Button>
            </div>
          </div>
        )}

        {selectedOrg && editModal === 'extend' && (
          <div className="space-y-4">
            <label className="block text-sm text-slate-600">Add Subscription Months</label>
            <input
              type="number"
              min={1}
              max={60}
              value={extendMonths}
              onChange={(e) => setExtendMonths(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setEditModal(null)}>Cancel</Button>
              <Button
                loading={saving}
                onClick={() => handlePatchOrg(selectedOrg.id, { extendMonths }, 'Subscription extended')}
              >
                Extend Subscription
              </Button>
            </div>
          </div>
        )}

        {selectedOrg && editModal === 'edit' && (
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Company Name</label>
              <input
                value={editCompanyName}
                onChange={(e) => setEditCompanyName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number</label>
              <input
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Price / Student / Month (₹)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={editPricePerStudentInr}
                  onChange={(e) => setEditPricePerStudentInr(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Monthly Subscription (₹)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={editMonthlySubInr}
                  onChange={(e) => setEditMonthlySubInr(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setEditModal(null)}>Cancel</Button>
              <Button
                loading={saving}
                onClick={() =>
                  handlePatchOrg(
                    selectedOrg.id,
                    {
                      companyName: editCompanyName,
                      phoneNumber: editPhone,
                      pricePerStudentMonthlyInr: editPricePerStudentInr,
                      monthlySubscriptionAmountInr: editMonthlySubInr,
                    },
                    'Organization & pricing updated'
                  )
                }
              >
                Save Changes
              </Button>
            </div>
          </div>
        )}

        {selectedOrg && editModal === 'view' && (
          <div className="space-y-3 text-sm">
            <p><strong>Company:</strong> {selectedOrg.company_name}</p>
            <p><strong>Admin:</strong> {selectedOrg.admin?.full_name} ({selectedOrg.admin?.email})</p>
            <p><strong>Phone:</strong> {selectedOrg.contact_phone || 'N/A'}</p>
            <p><strong>Student Limit:</strong> {selectedOrg.student_limit} (Used: {selectedOrg.studentsUsed}, Available: {selectedOrg.availableStudents})</p>
            <p><strong>Expiry:</strong> {selectedOrg.subscription?.expiry_date ? new Date(selectedOrg.subscription.expiry_date).toLocaleString() : 'N/A'}</p>
          </div>
        )}

        {selectedOrg && editModal === 'payments' && (
          <div className="space-y-3">
            {orgPayments.length === 0 ? (
              <p className="text-sm text-slate-500">No payments recorded for this organization yet.</p>
            ) : (
              orgPayments.map((p) => (
                <div key={String(p.id)} className="p-3 rounded-xl border border-slate-200 flex justify-between text-sm">
                  <div>
                    <p className="font-semibold">{String(p.invoice_number || p.razorpay_payment_id)}</p>
                    <p className="text-xs text-slate-500">+{String(p.slots_added)} slots • {String(p.duration_months)} mo</p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold">₹{Number(p.amount_paise) / 100}</p>
                    <Badge tone={p.status === 'captured' ? 'green' : 'amber'}>{String(p.status)}</Badge>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(archiveTarget)}
        title="Archive Admin Organization"
        message={`Archive ${archiveTarget?.company_name}? Existing student records are preserved safely while login access is disabled.`}
        confirmLabel="Archive"
        loading={saving}
        onCancel={() => setArchiveTarget(null)}
        onConfirm={() => {
          if (archiveTarget) {
            void handlePatchOrg(archiveTarget.id, { status: 'archived' }, 'Organization archived');
            setArchiveTarget(null);
          }
        }}
      />
    </PortalLayout>
  );
}
