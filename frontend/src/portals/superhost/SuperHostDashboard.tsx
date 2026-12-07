import React, { useEffect, useState } from 'react';
import {
  Building2,
  Users,
  GraduationCap,
  School,
  CheckCircle2,
  AlertTriangle,
  CreditCard,
  TrendingUp,
  Activity,
  Server,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { PortalLayout, type NavItem } from '../../layouts/PortalLayout';
import { Badge, Card, PageLoader, StatCard } from '../../components/ui/Primitives';
import { BarChartCard } from '../../components/charts/SimpleCharts';

export const superHostNav: NavItem[] = [
  { label: 'Dashboard', to: '/superhost', icon: <TrendingUp className="w-4 h-4" /> },
  { label: 'Admin Accounts', to: '/superhost/admins', icon: <Building2 className="w-4 h-4" /> },
  { label: 'Payments', to: '/superhost/payments', icon: <CreditCard className="w-4 h-4" /> },
  { label: 'Server & LB', to: '/superhost/infrastructure', icon: <Server className="w-4 h-4" /> },
];

interface DashboardData {
  metrics: {
    totalRegisteredCompanies: number;
    totalActiveAdmins: number;
    totalStudents: number;
    totalColleges: number;
    totalActiveSubscriptions: number;
    expiredSubscriptions: number;
    totalPaymentsCount: number;
    totalRevenueInr: number;
    monthlyRevenueInr: number;
    yearlyRevenueInr: number;
  };
  charts: {
    revenueSeries: Array<{ month: string; revenueInr: number }>;
    subscriptionBreakdown: Array<{ label: string; count: number }>;
  };
  recentActivities: Array<{
    id: string;
    action: string;
    resource_type: string;
    created_at: string;
    organizations?: { company_name: string };
  }>;
  paymentHistory: Array<{
    id: string;
    amount_paise: number;
    status: string;
    invoice_number?: string;
    paid_at?: string;
    created_at: string;
    organizations?: { company_name: string };
  }>;
}

export default function SuperHostDashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<DashboardData>('/organizations/superhost/dashboard')
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  return (
    <PortalLayout portalTitle="Super Host Control Panel" navItems={superHostNav}>
      {loading || !data ? (
        <PageLoader />
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-4">
            <StatCard
              label="Registered Companies"
              value={data.metrics.totalRegisteredCompanies}
              subtext={`${data.metrics.totalActiveAdmins} active admins`}
              icon={<Building2 className="w-5 h-5" />}
              accent="navy"
            />
            <StatCard
              label="Total Students"
              value={data.metrics.totalStudents.toLocaleString()}
              subtext={`Across ${data.metrics.totalColleges} colleges`}
              icon={<GraduationCap className="w-5 h-5" />}
              accent="purple"
            />
            <StatCard
              label="Subscriptions"
              value={`${data.metrics.totalActiveSubscriptions} Active`}
              subtext={`${data.metrics.expiredSubscriptions} expired`}
              icon={data.metrics.expiredSubscriptions > 0 ? <AlertTriangle className="w-5 h-5" /> : <CheckCircle2 className="w-5 h-5" />}
              accent={data.metrics.expiredSubscriptions > 0 ? 'amber' : 'emerald'}
            />
            <StatCard
              label="Monthly Revenue"
              value={`₹${data.metrics.monthlyRevenueInr.toLocaleString()}`}
              subtext={`Yearly: ₹${data.metrics.yearlyRevenueInr.toLocaleString()} (${data.metrics.totalPaymentsCount} txns)`}
              icon={<CreditCard className="w-5 h-5" />}
              accent="emerald"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2">
              <BarChartCard
                title="Platform Revenue Trend (Last 6 Months)"
                subtitle={`Lifetime Captured Revenue: ₹${data.metrics.totalRevenueInr.toLocaleString()}`}
                data={data.charts.revenueSeries.map((r) => ({ label: r.month, value: r.revenueInr }))}
                valuePrefix="₹"
              />
            </div>
            <BarChartCard
              title="Subscription Health"
              subtitle="Active vs Expired Organizations"
              data={data.charts.subscriptionBreakdown.map((s) => ({ label: s.label, value: s.count }))}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="p-5">
              <div className="flex items-center gap-2 mb-4">
                <Activity className="w-4 h-4 text-violet-700" />
                <h3 className="font-semibold text-[#0F1E3D]">Recent Platform Activities</h3>
              </div>
              <div className="divide-y divide-slate-100">
                {data.recentActivities.length === 0 ? (
                  <p className="text-sm text-slate-400 py-6 text-center">No recent activities logged.</p>
                ) : (
                  data.recentActivities.slice(0, 8).map((act) => (
                    <div key={act.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                      <div>
                        <p className="font-medium text-slate-800 capitalize">
                          {act.action.replace(/_/g, ' ')}
                        </p>
                        <p className="text-xs text-slate-500">
                          {act.organizations?.company_name || 'Platform'} • {act.resource_type}
                        </p>
                      </div>
                      <span className="text-xs text-slate-400 whitespace-nowrap">
                        {new Date(act.created_at).toLocaleDateString()}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </Card>

            <Card className="p-5">
              <div className="flex items-center gap-2 mb-4">
                <CreditCard className="w-4 h-4 text-violet-700" />
                <h3 className="font-semibold text-[#0F1E3D]">Recent Payment History</h3>
              </div>
              <div className="divide-y divide-slate-100">
                {data.paymentHistory.length === 0 ? (
                  <p className="text-sm text-slate-400 py-6 text-center">No Razorpay transactions yet.</p>
                ) : (
                  data.paymentHistory.slice(0, 8).map((p) => (
                    <div key={p.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                      <div>
                        <p className="font-medium text-slate-800">
                          {p.organizations?.company_name || 'Organization'}
                        </p>
                        <p className="text-xs text-slate-500">{p.invoice_number || 'Pending Invoice'}</p>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold text-[#0F1E3D]">₹{(p.amount_paise / 100).toLocaleString()}</p>
                        <Badge tone={p.status === 'captured' ? 'green' : 'amber'}>{p.status}</Badge>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </Card>
          </div>
        </div>
      )}
    </PortalLayout>
  );
}
