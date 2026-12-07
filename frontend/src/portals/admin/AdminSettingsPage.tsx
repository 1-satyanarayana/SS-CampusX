import React, { useCallback, useEffect, useState } from 'react';
import { Save, Megaphone } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { PortalLayout } from '../../layouts/PortalLayout';
import { adminNav } from './AdminDashboard';
import { Button, Card, FileUploadButton, PageLoader } from '../../components/ui/Primitives';
import { useToast } from '../../hooks/useToast';
import { useAuth } from '../../hooks/useAuth';

export default function AdminSettingsPage() {
  const { pushToast } = useToast();
  const { refreshUser } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    companyName: '',
    portalSubText: '',
    companyAddress: '',
    contactPhone: '',
    academicYear: '2026-2027',
    openExamInNewTab: false,
    enableTabSwitchMonitoring: true,
    maxTabSwitchWarnings: 3,
    autoSubmitOnExpiry: true,
    autoSubmitOnTabLimit: false,
    isPublicLeaderboardEnabled: true,
  });

  const [announcement, setAnnouncement] = useState({ title: '', message: '' });

  const loadSettings = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{
        organization: Record<string, unknown>;
        settings: Record<string, unknown>;
        leaderboardSettings: Record<string, unknown>;
      }>('/settings');
      setForm({
        companyName: String(res.organization?.company_name || ''),
        portalSubText: String(res.settings?.portal_sub_text || ''),
        companyAddress: String(res.organization?.company_address || ''),
        contactPhone: String(res.organization?.contact_phone || ''),
        academicYear: String(res.settings?.academic_year || '2026-2027'),
        openExamInNewTab: Boolean(res.settings?.open_exam_in_new_tab),
        enableTabSwitchMonitoring: Boolean(res.settings?.enable_tab_switch_monitoring ?? true),
        maxTabSwitchWarnings: Number(res.settings?.max_tab_switch_warnings ?? 3),
        autoSubmitOnExpiry: Boolean(res.settings?.auto_submit_on_expiry ?? true),
        autoSubmitOnTabLimit: Boolean(res.settings?.auto_submit_on_tab_limit ?? false),
        isPublicLeaderboardEnabled: Boolean(res.leaderboardSettings?.is_public_leaderboard_enabled ?? true),
      });
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiRequest('/settings', { method: 'PATCH', body: JSON.stringify(form) });
      pushToast('success', 'Organization & exam settings saved');
      await refreshUser();
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = async (file: File) => {
    const fd = new FormData();
    fd.append('logo', file);
    try {
      await apiRequest('/settings/logo', { method: 'POST', body: fd });
      pushToast('success', 'Company logo updated');
      await refreshUser();
    } catch (err) {
      pushToast('error', (err as Error).message);
    }
  };

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/settings/announcements', {
        method: 'POST',
        body: JSON.stringify({ ...announcement, announcementType: 'general', targetRoute: '/student/exams' }),
      });
      pushToast('success', 'Announcement pushed to student ticker');
      setAnnouncement({ title: '', message: '' });
    } catch (err) {
      pushToast('error', (err as Error).message);
    }
  };

  return (
    <PortalLayout portalTitle="Organization & Exam Settings" navItems={adminNav}>
      {loading ? (
        <PageLoader />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleSave} className="lg:col-span-2 space-y-6">
            <Card className="p-6 space-y-4">
              <h3 className="font-bold text-[#0F1E3D]">Organization Profile & Branding</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold mb-1">Company Name</label>
                  <input value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} className="w-full px-3 py-2 rounded-xl border text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Sub Text (Header Subtitle)</label>
                  <input
                    value={form.portalSubText}
                    onChange={(e) => setForm({ ...form, portalSubText: e.target.value })}
                    placeholder="e.g., Empowering Student Excellence"
                    className="w-full px-3 py-2 rounded-xl border text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Academic Year</label>
                  <input value={form.academicYear} onChange={(e) => setForm({ ...form, academicYear: e.target.value })} className="w-full px-3 py-2 rounded-xl border text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Contact Details</label>
                  <input value={form.contactPhone} onChange={(e) => setForm({ ...form, contactPhone: e.target.value })} className="w-full px-3 py-2 rounded-xl border text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Company Logo Upload</label>
                  <FileUploadButton
                    accept="image/*"
                    buttonLabel="Choose Logo Image"
                    helperText="PNG, JPG, WebP (max 5 MB)"
                    onFilesSelected={(list) => {
                      const f = list[0];
                      if (f) void handleLogoUpload(f);
                    }}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold mb-1">Company Address</label>
                  <input value={form.companyAddress} onChange={(e) => setForm({ ...form, companyAddress: e.target.value })} className="w-full px-3 py-2 rounded-xl border text-sm" />
                </div>
              </div>
            </Card>

            <Card className="p-6 space-y-4">
              <h3 className="font-bold text-[#0F1E3D]">Exam Rules, Tab Behavior & Monitoring</h3>
              <p className="text-xs text-slate-500">
                Note: Browsers cannot strictly prevent users from switching OS tabs or windows. Enabling monitoring logs tab switches, displays transparent student notices, and triggers configurable warnings.
              </p>
              <div className="space-y-3 text-sm">
                <label className="flex items-center gap-2.5">
                  <input type="checkbox" checked={form.openExamInNewTab} onChange={(e) => setForm({ ...form, openExamInNewTab: e.target.checked })} />
                  Open examinations in a new browser tab
                </label>
                <label className="flex items-center gap-2.5">
                  <input type="checkbox" checked={form.enableTabSwitchMonitoring} onChange={(e) => setForm({ ...form, enableTabSwitchMonitoring: e.target.checked })} />
                  Enable configurable tab-switch monitoring & student warnings
                </label>
                <label className="flex items-center gap-2.5">
                  <input type="checkbox" checked={form.autoSubmitOnExpiry} onChange={(e) => setForm({ ...form, autoSubmitOnExpiry: e.target.checked })} />
                  Auto-submit examinations on official server deadline expiry
                </label>
                <label className="flex items-center gap-2.5">
                  <input type="checkbox" checked={form.isPublicLeaderboardEnabled} onChange={(e) => setForm({ ...form, isPublicLeaderboardEnabled: e.target.checked })} />
                  Show authorized Exam Toppers leaderboard on Student Portal
                </label>
                <div className="max-w-xs">
                  <label className="block text-xs font-semibold mb-1">Max Tab-Switch Warnings</label>
                  <input type="number" min={0} max={20} value={form.maxTabSwitchWarnings} onChange={(e) => setForm({ ...form, maxTabSwitchWarnings: Number(e.target.value) })} className="w-full px-3 py-1.5 rounded-xl border text-sm" />
                </div>
              </div>

              <div className="pt-2">
                <Button type="submit" loading={saving}><Save className="w-4 h-4" /> Save All Settings</Button>
              </div>
            </Card>
          </form>

          <Card className="p-6 space-y-4 h-fit">
            <div className="flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-violet-700" />
              <h3 className="font-bold text-[#0F1E3D]">Broadcast Ticker Announcement</h3>
            </div>
            <form onSubmit={handlePublishAnnouncement} className="space-y-3">
              <input required placeholder="Headline..." value={announcement.title} onChange={(e) => setAnnouncement({ ...announcement, title: e.target.value })} className="w-full px-3 py-2 rounded-xl border text-sm" />
              <textarea required rows={3} placeholder="Ticker message..." value={announcement.message} onChange={(e) => setAnnouncement({ ...announcement, message: e.target.value })} className="w-full px-3 py-2 rounded-xl border text-sm" />
              <Button type="submit" className="w-full">Publish to Student Ticker</Button>
            </form>
          </Card>
        </div>
      )}
    </PortalLayout>
  );
}
