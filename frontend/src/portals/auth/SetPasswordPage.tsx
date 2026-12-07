import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound } from 'lucide-react';
import { apiRequest, setStoredTokens } from '../../services/api';
import { useAuth } from '../../hooks/useAuth';
import { useToast } from '../../hooks/useToast';
import { Button, Card } from '../../components/ui/Primitives';

export default function SetPasswordPage() {
  const { user, refreshUser } = useAuth();
  const { pushToast } = useToast();
  const navigate = useNavigate();

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);

  // Extract Supabase invite/recovery hash tokens if redirected directly from email link
  useEffect(() => {
    const hash = window.location.hash;
    if (hash && hash.includes('access_token=')) {
      const params = new URLSearchParams(hash.slice(1));
      const accessToken = params.get('access_token');
      const refreshToken = params.get('refresh_token') || undefined;
      if (accessToken) {
        setStoredTokens(accessToken, refreshToken);
        void refreshUser();
      }
    }
  }, [refreshUser]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) {
      pushToast('error', 'Password must be at least 8 characters.');
      return;
    }
    if (password !== confirm) {
      pushToast('error', 'Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      await apiRequest('/auth/complete-password-setup', {
        method: 'POST',
        body: JSON.stringify({ newPassword: password }),
      });
      await refreshUser();
      pushToast('success', 'Password configured successfully!');
      const routeMap = {
        super_host: '/superhost',
        admin: '/admin',
        staff: '/staff',
        student: '/student',
      };
      navigate(user ? routeMap[user.role] : '/login');
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0F1E3D] flex items-center justify-center p-4">
      <Card className="w-full max-w-md p-6 sm:p-8">
        <div className="flex items-center gap-3 mb-4">
          <div className="p-2.5 rounded-xl bg-violet-100 text-violet-700">
            <KeyRound className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-[#0F1E3D]">Set Your Secure Password</h1>
            <p className="text-xs text-slate-500">Complete your account verification & password setup</p>
          </div>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">New Password (min 8 chars)</label>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Confirm Password</label>
            <input
              type="password"
              required
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
            />
          </div>
          <Button type="submit" loading={loading} className="w-full">
            Save Password & Continue
          </Button>
        </form>
      </Card>
    </div>
  );
}
