import React, { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  School,
  BookOpen,
  FileCheck2,
  Code2,
  BarChart3,
  UploadCloud,
  Users,
  Settings,
  ArrowUpRight,
  GraduationCap,
  CheckCircle2,
  Clock,
  Receipt,
  Plus,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { PortalLayout, type NavItem } from '../../layouts/PortalLayout';
import { Badge, Button, Card, CardChip, Modal, NotchedCard, PageLoader, StatCard } from '../../components/ui/Primitives';
import { useToast } from '../../hooks/useToast';
import { useAuth } from '../../hooks/useAuth';

export const adminNav: NavItem[] = [
  { label: 'Dashboard', to: '/admin', icon: <LayoutDashboard className="w-4 h-4" /> },
  { label: 'Colleges & Students', to: '/admin/colleges', icon: <School className="w-4 h-4" /> },
  { label: 'Materials', to: '/admin/materials', icon: <BookOpen className="w-4 h-4" /> },
  { label: 'General Exams', to: '/admin/general-exams', icon: <FileCheck2 className="w-4 h-4" /> },
  { label: 'Technical Exams', to: '/admin/technical-exams', icon: <Code2 className="w-4 h-4" /> },
  { label: 'Exam Results', to: '/admin/results', icon: <BarChart3 className="w-4 h-4" /> },
  { label: 'Result Uploads', to: '/admin/result-uploads', icon: <UploadCloud className="w-4 h-4" /> },
  { label: 'Staff & Permissions', to: '/admin/staff', icon: <Users className="w-4 h-4" /> },
  { label: 'Settings', to: '/admin/settings', icon: <Settings className="w-4 h-4" /> },
];

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

interface OrgDashboardResponse {
  organization: {
    id: string;
    company_name: string;
    company_logo_url?: string | null;
    student_limit: number;
    status: string;
  };
  subscription: {
    plan_name: string;
    expiry_date: string;
    computedStatus: string;
  } | null;
  stats: {
    totalColleges: number;
    totalStudents: number;
    activeStudents: number;
    totalStaff: number;
    totalMaterials: number;
    totalExams: number;
    activeExams: number;
    completedExams: number;
    pendingResults: number;
    studentLimit: number;
    availableStudentSlots: number;
  };
}

export default function AdminDashboard() {
  const { pushToast } = useToast();
  const { refreshUser } = useAuth();
  const [data, setData] = useState<OrgDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const [additionalSlots, setAdditionalSlots] = useState(100);
  const [durationMonths, setDurationMonths] = useState(1);
  const [quote, setQuote] = useState<{
    perSlotMonthlyInr: number;
    monthlySubscriptionInr: number;
    slotCostInr: number;
    subscriptionCostInr: number;
    amountInr: number;
  } | null>(null);
  const [paying, setPaying] = useState(false);
  const [receipt, setReceipt] = useState<{ invoice_number: string; new_student_limit: number; new_expiry_date: string } | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<OrgDashboardResponse>('/organizations/my/dashboard');
      setData(res);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    if (!upgradeOpen) return;
    apiRequest<{
      perSlotMonthlyInr: number;
      monthlySubscriptionInr: number;
      slotCostInr: number;
      subscriptionCostInr: number;
      amountInr: number;
    }>('/payments/quote', {
      method: 'POST',
      body: JSON.stringify({
        additionalSlots: Math.max(0, Number(additionalSlots) || 0),
        durationMonths: Math.max(1, Number(durationMonths) || 1),
      }),
    })
      .then((res) => setQuote(res))
      .catch(() => setQuote(null));
  }, [upgradeOpen, additionalSlots, durationMonths]);

  const handleRazorpayUpgrade = async () => {
    if (!window.Razorpay) {
      pushToast('error', 'Razorpay Checkout script failed to load. Check internet connectivity.');
      return;
    }
    setPaying(true);
    try {
      const idempotencyKey = `upg_${Date.now()}_${additionalSlots}_${durationMonths}`;
      const orderRes = await apiRequest<{
        checkout: { keyId: string; razorpayOrderId: string; amountPaise: number; currency: string };
      }>('/payments/orders', {
        method: 'POST',
        idempotencyKey,
        body: JSON.stringify({ additionalSlots, durationMonths }),
      });

      const rzp = new window.Razorpay({
        key: orderRes.checkout.keyId,
        amount: orderRes.checkout.amountPaise,
        currency: orderRes.checkout.currency,
        name: data?.organization.company_name || 'LMS Upgrade',
        description: `+${additionalSlots} Student Slots (${durationMonths} months)`,
        order_id: orderRes.checkout.razorpayOrderId,
        handler: async (response: {
          razorpay_payment_id: string;
          razorpay_order_id: string;
          razorpay_signature: string;
        }) => {
          try {
            const verifyRes = await apiRequest<{
              verified: boolean;
              receipt: { invoice_number: string; new_student_limit: number; new_expiry_date: string };
            }>('/payments/verify', {
              method: 'POST',
              idempotencyKey: `ver_${response.razorpay_payment_id}`,
              body: JSON.stringify({
                razorpayOrderId: response.razorpay_order_id,
                razorpayPaymentId: response.razorpay_payment_id,
                razorpaySignature: response.razorpay_signature,
              }),
            });
            setReceipt(verifyRes.receipt);
            setUpgradeOpen(false);
            pushToast('success', 'Payment verified! Student limit and subscription upgraded.');
            await Promise.all([loadDashboard(), refreshUser()]);
          } catch (err) {
            pushToast('error', (err as Error).message);
          } finally {
            setPaying(false);
          }
        },
        modal: {
          ondismiss: () => setPaying(false),
        },
        theme: { color: '#6D28D9' },
      });

      rzp.open();
    } catch (err) {
      pushToast('error', (err as Error).message);
      setPaying(false);
    }
  };

  return (
    <PortalLayout portalTitle="Organization Admin Portal" navItems={adminNav}>
      {loading || !data ? (
        <PageLoader />
      ) : (
        <div className="space-y-6">
          {/* Top Student Limit Upgrade Card */}
          <NotchedCard
            tone="brand"
            cornerIcon={<Plus className="w-5 h-5" />}
            onCornerClick={() => setUpgradeOpen(true)}
            cornerTitle="Increase Student Limit"
            surfaceClassName="p-5 sm:p-6 shadow-lg"
          >
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 pr-12 lg:pr-14">
              <div className="flex items-center gap-4 min-w-0">
                {data.organization.company_logo_url ? (
                  <img
                    src={data.organization.company_logo_url}
                    alt={data.organization.company_name}
                    className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-white p-1 object-cover shrink-0"
                  />
                ) : (
                  <CardChip className="w-11 h-7" />
                )}
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {data.organization.company_logo_url && <CardChip />}
                    <h2 className="text-lg sm:text-xl font-bold truncate">{data.organization.company_name}</h2>
                    <Badge tone={data.subscription?.computedStatus === 'expired' ? 'red' : 'green'}>
                      {data.subscription?.computedStatus || 'active'}
                    </Badge>
                  </div>
                  <p className="text-xs text-white/75 mt-1">
                    Expiry:{' '}
                    {data.subscription?.expiry_date
                      ? new Date(data.subscription.expiry_date).toLocaleDateString()
                      : 'N/A'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 sm:gap-5">
                <div className="grid grid-cols-3 gap-3 sm:gap-5 text-center bg-white/10 border border-white/10 rounded-2xl px-4 sm:px-5 py-2.5 sm:py-3">
                  <div>
                    <p className="text-[11px] text-white/75 uppercase">Current Limit</p>
                    <p className="text-base sm:text-lg font-bold">{data.stats.studentLimit.toLocaleString()}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-white/75 uppercase">Used</p>
                    <p className="text-base sm:text-lg font-bold">{data.stats.totalStudents.toLocaleString()}</p>
                  </div>
                  <div>
                    <p className="text-[11px] text-violet-200 uppercase">Available</p>
                    <p className="text-base sm:text-lg font-bold text-emerald-300">
                      {data.stats.availableStudentSlots.toLocaleString()}
                    </p>
                  </div>
                </div>
                <Button onClick={() => setUpgradeOpen(true)} className="bg-amber-400 hover:bg-amber-300 text-[#0F1E3D] font-semibold">
                  Increase Student Limit <ArrowUpRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          </NotchedCard>

          {receipt && (
            <Card className="p-4 border-emerald-200 bg-emerald-50 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 text-emerald-900">
                <Receipt className="w-5 h-5 text-emerald-700" />
                <div className="text-sm">
                  <strong>Payment Verified!</strong> Invoice <code>{receipt.invoice_number}</code> • New Limit:{' '}
                  <strong>{receipt.new_student_limit.toLocaleString()}</strong> students
                </div>
              </div>
              <Button size="sm" variant="outline" onClick={() => setReceipt(null)}>
                Dismiss
              </Button>
            </Card>
          )}

          {/* Dashboard KPI Cards (4-col PC/Tablet, 2-col Mobile) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-4">
            <StatCard
              label="Total Colleges"
              value={data.stats.totalColleges}
              icon={<School className="w-5 h-5" />}
              accent="navy"
            />
            <StatCard
              label="Total Students"
              value={data.stats.totalStudents.toLocaleString()}
              subtext={`${data.stats.activeStudents.toLocaleString()} active`}
              icon={<GraduationCap className="w-5 h-5" />}
              accent="purple"
            />
            <StatCard
              label="Total Staff"
              value={data.stats.totalStaff}
              subtext={`${data.stats.totalMaterials} materials uploaded`}
              icon={<Users className="w-5 h-5" />}
              accent="navy"
            />
            <StatCard
              label="Total Exams"
              value={data.stats.totalExams}
              subtext={`${data.stats.activeExams} live • ${data.stats.completedExams} completed`}
              icon={<FileCheck2 className="w-5 h-5" />}
              accent="emerald"
            />
            <StatCard
              label="Active Exams"
              value={data.stats.activeExams}
              icon={<CheckCircle2 className="w-5 h-5" />}
              accent="emerald"
            />
            <StatCard
              label="Completed Exams"
              value={data.stats.completedExams}
              icon={<BarChart3 className="w-5 h-5" />}
              accent="navy"
            />
            <StatCard
              label="Pending Results"
              value={data.stats.pendingResults}
              subtext="Awaiting manual grading"
              icon={<Clock className="w-5 h-5" />}
              accent={data.stats.pendingResults > 0 ? 'amber' : 'emerald'}
            />
            <StatCard
              label="Available Slots"
              value={data.stats.availableStudentSlots.toLocaleString()}
              subtext={`Of ${data.stats.studentLimit.toLocaleString()} total`}
              icon={<BookOpen className="w-5 h-5" />}
              accent="purple"
            />
          </div>
        </div>
      )}

      {/* Razorpay Student Limit Upgrade Modal */}
      <Modal open={upgradeOpen} onClose={() => setUpgradeOpen(false)} title="Upgrade Student Limit & Subscription">
        <div className="space-y-4">
          <p className="text-xs text-slate-500">
            Enter any number of additional student slots and subscription duration in months. Pricing is configured by your Super Host and verified server-side via Razorpay.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Additional Student Slots (Enter any number)
              </label>
              <input
                type="number"
                min={0}
                max={500000}
                step={1}
                value={additionalSlots}
                onChange={(e) => setAdditionalSlots(Math.max(0, Number(e.target.value)))}
                placeholder="e.g., 50, 250, 1200"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Subscription Duration (Months)
              </label>
              <input
                type="number"
                min={1}
                max={120}
                step={1}
                value={durationMonths}
                onChange={(e) => setDurationMonths(Math.max(1, Number(e.target.value)))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </div>

          <div className="p-4 rounded-xl bg-violet-50 border border-violet-200 space-y-2">
            {quote && (
              <div className="space-y-1 text-xs text-violet-900 border-b border-violet-200/80 pb-2">
                <div className="flex justify-between">
                  <span>Student Slots ({additionalSlots} × ₹{quote.perSlotMonthlyInr}/mo × {durationMonths} mo)</span>
                  <span className="font-semibold">₹{quote.slotCostInr.toLocaleString()}</span>
                </div>
                <div className="flex justify-between">
                  <span>Monthly Subscription (₹{quote.monthlySubscriptionInr}/mo × {durationMonths} mo)</span>
                  <span className="font-semibold">₹{quote.subscriptionCostInr.toLocaleString()}</span>
                </div>
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-violet-900">Total Payable Amount</span>
              <span className="text-xl font-bold text-violet-800">
                {quote !== null ? `₹${quote.amountInr.toLocaleString()}` : 'Calculating...'}
              </span>
            </div>
          </div>

          <div className="flex justify-end gap-3 pt-2">
            <Button variant="outline" onClick={() => setUpgradeOpen(false)}>
              Cancel
            </Button>
            <Button loading={paying} onClick={handleRazorpayUpgrade}>
              Pay Securely with Razorpay
            </Button>
          </div>
        </div>
      </Modal>
    </PortalLayout>
  );
}
