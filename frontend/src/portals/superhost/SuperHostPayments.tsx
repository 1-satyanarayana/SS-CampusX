import React, { useEffect, useState } from 'react';
import { CreditCard } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { PortalLayout } from '../../layouts/PortalLayout';
import { superHostNav } from './SuperHostDashboard';
import { Badge, Card, EmptyState, PageLoader } from '../../components/ui/Primitives';

export default function SuperHostPayments() {
  const [payments, setPayments] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest<{ payments: Array<Record<string, unknown>> }>('/payments/history')
      .then((res) => setPayments(res.payments))
      .finally(() => setLoading(false));
  }, []);

  return (
    <PortalLayout portalTitle="Platform Payment History" navItems={superHostNav}>
      {loading ? (
        <PageLoader />
      ) : payments.length === 0 ? (
        <EmptyState
          icon={<CreditCard className="w-6 h-6" />}
          title="No Payments Recorded"
          description="Razorpay transactions from admin student-limit upgrades and subscription renewals will appear here."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Invoice</th>
                  <th className="px-4 py-3">Organization</th>
                  <th className="px-4 py-3">Razorpay Payment ID</th>
                  <th className="px-4 py-3">Slots / Months</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.map((p) => {
                  const org = p.organizations as { company_name?: string } | undefined;
                  return (
                    <tr key={String(p.id)} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3 font-medium text-[#0F1E3D]">{String(p.invoice_number || '-')}</td>
                      <td className="px-4 py-3">{org?.company_name || '-'}</td>
                      <td className="px-4 py-3 font-mono text-xs">{String(p.razorpay_payment_id || '-')}</td>
                      <td className="px-4 py-3">+{String(p.slots_added)} / {String(p.duration_months)}m</td>
                      <td className="px-4 py-3 font-semibold">₹{(Number(p.amount_paise) / 100).toLocaleString()}</td>
                      <td className="px-4 py-3">
                        <Badge tone={p.status === 'captured' ? 'green' : 'amber'}>{String(p.status)}</Badge>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {new Date(String(p.created_at)).toLocaleString()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </PortalLayout>
  );
}
