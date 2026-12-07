import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff, GraduationCap, Loader2, Lock, Mail, Sparkles } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { useToast } from '../../hooks/useToast';

const REMEMBER_ID_KEY = 'lms_remember_identifier';

export default function LoginPage() {
  const { login } = useAuth();
  const { pushToast } = useToast();
  const navigate = useNavigate();

  const savedIdentifier = localStorage.getItem(REMEMBER_ID_KEY) || '';
  const [identifier, setIdentifier] = useState(savedIdentifier);
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(Boolean(savedIdentifier));
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0 });

  const handlePointerMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width - 0.5;
    const ny = (e.clientY - rect.top) / rect.height - 0.5;
    setTilt({
      rx: Number((-ny * 8).toFixed(2)),
      ry: Number((nx * 10).toFixed(2)),
    });
  };

  const resetTilt = () => setTilt({ rx: 0, ry: 0 });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      if (rememberMe && identifier.trim()) {
        localStorage.setItem(REMEMBER_ID_KEY, identifier.trim());
      } else {
        localStorage.removeItem(REMEMBER_ID_KEY);
      }

      const ctx = await login(identifier, password);
      pushToast('success', `Welcome back, ${ctx.profile.full_name}`);
      if (ctx.profile.must_reset_password) {
        navigate('/auth/set-password');
        return;
      }
      const routeMap = {
        super_host: '/superhost',
        admin: '/admin',
        staff: '/staff',
        student: '/student',
      };
      navigate(routeMap[ctx.role] || '/student');
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      onMouseMove={handlePointerMove}
      onMouseLeave={resetTilt}
      className="min-h-dvh w-full relative overflow-hidden bg-[radial-gradient(ellipse_at_top,#FFFFFF_0%,#F8FAFC_45%,#EEF2FF_82%,#E0E7FF_100%)] flex items-center justify-center px-4 py-10 sm:py-14"
      style={{ perspective: '1400px' }}
    >
      {/* Subtle 3D Architectural Studio Floor Grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-[-20%] -bottom-24 h-72 opacity-50"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(99,102,241,0.13) 1px, transparent 1px), linear-gradient(to bottom, rgba(99,102,241,0.13) 1px, transparent 1px)',
          backgroundSize: '42px 42px',
          transform: 'rotateX(68deg)',
          maskImage: 'linear-gradient(to top, rgba(0,0,0,0.85), transparent)',
          WebkitMaskImage: 'linear-gradient(to top, rgba(0,0,0,0.85), transparent)',
        }}
      />

      {/* Floating 3D Pearl & Crystal Studio Objects */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-16 -right-14 w-64 h-64 sm:w-80 sm:h-80 rounded-full animate-float-3d"
        style={{
          background:
            'radial-gradient(circle at 30% 28%, #FFFFFF 0%, #EDE9FE 48%, #C7D2FE 88%, #A5B4FC 100%)',
          boxShadow:
            'inset -18px -22px 40px rgba(99,102,241,0.18), inset 10px 10px 24px rgba(255,255,255,0.95), 0 28px 60px rgba(99,102,241,0.16)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-14 left-[7%] w-16 h-16 sm:w-22 sm:h-22 rounded-full animate-float-3d-reverse"
        style={{
          background:
            'radial-gradient(circle at 30% 28%, #FFFFFF 0%, #DDD6FE 55%, #8B5CF6 100%)',
          boxShadow:
            'inset -8px -10px 18px rgba(76,29,149,0.22), 0 18px 34px rgba(124,58,237,0.20)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-16 -left-14 w-60 h-60 sm:w-72 sm:h-72 rounded-full animate-float-3d"
        style={{
          background:
            'radial-gradient(circle at 34% 30%, #FFFFFF 0%, #F3E8FF 52%, #DDD6FE 92%)',
          boxShadow:
            'inset -16px -18px 34px rgba(109,40,217,0.14), inset 8px 8px 22px rgba(255,255,255,0.95), 0 26px 50px rgba(99,102,241,0.14)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none hidden sm:block absolute bottom-20 right-[11%] w-28 h-28 rounded-3xl border border-white bg-white/75 backdrop-blur-md animate-float-3d-reverse shadow-[0_24px_45px_rgba(79,70,229,0.14),inset_0_2px_6px_rgba(255,255,255,1)]"
        style={{ transform: 'rotate(22deg)' }}
      />

      {/* Interactive 3D Stage */}
      <div
        className="relative w-full max-w-[430px] sm:max-w-[460px] transition-transform duration-300 ease-out"
        style={{
          transformStyle: 'preserve-3d',
          transform: `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg)`,
        }}
      >
        {/* Back 3D Depth Layer Plate */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-3 -bottom-3 top-6 rounded-[36px] bg-gradient-to-br from-indigo-100/80 via-white/70 to-violet-100/80 border border-white/90 shadow-[0_25px_60px_-15px_rgba(79,70,229,0.22)]"
          style={{ transform: 'translateZ(-24px)' }}
        />

        {/* Floating 3D Brand Crest Badge */}
        <div
          className="relative z-30 flex justify-center -mb-6"
          style={{ transform: 'translateZ(64px)' }}
        >
          <div className="inline-flex items-center gap-2.5 px-4 py-2 rounded-2xl bg-white text-[#0F1E3D] border border-indigo-100 shadow-[0_18px_36px_-10px_rgba(79,70,229,0.28),inset_0_2px_4px_rgba(255,255,255,1)]">
            <span className="w-7 h-7 rounded-xl bg-gradient-to-br from-[#6D28D9] via-[#4F46E5] to-[#1D4ED8] flex items-center justify-center shadow-[0_6px_14px_rgba(79,70,229,0.38),inset_0_1px_1px_rgba(255,255,255,0.5)]">
              <GraduationCap className="w-4 h-4 text-white" />
            </span>
            <span className="text-xs sm:text-sm font-bold tracking-wide">SS Campus LMS</span>
            <Sparkles className="w-3.5 h-3.5 text-violet-600" />
          </div>
        </div>

        {/* Main 3D White Porcelain Card */}
        <div
          className="relative z-20 rounded-[36px] bg-gradient-to-b from-white via-white to-[#F8FAFF] border border-white px-6 sm:px-10 pt-11 pb-9 shadow-[0_35px_80px_-20px_rgba(79,70,229,0.22),0_18px_38px_-14px_rgba(15,23,42,0.10),inset_0_2px_6px_rgba(255,255,255,1),inset_0_-10px_22px_rgba(99,102,241,0.06)]"
          style={{ transform: 'translateZ(36px)', transformStyle: 'preserve-3d' }}
        >
          {/* Heading */}
          <div className="text-center mb-7" style={{ transform: 'translateZ(18px)' }}>
            <div className="inline-flex items-center justify-center gap-1.5 relative">
              <h1 className="text-3xl sm:text-[34px] font-extrabold bg-gradient-to-r from-[#0F1E3D] via-[#3730A3] to-[#6D28D9] bg-clip-text text-transparent tracking-tight">
                Hello!
              </h1>
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="w-5 h-5 -mt-5 text-violet-700"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.3"
                strokeLinecap="round"
              >
                <path d="M5 12L9 8" />
                <path d="M10 15L16 12" />
                <path d="M3 6L5 2" />
              </svg>
            </div>
            <p className="text-xs sm:text-sm font-medium text-slate-500 mt-1">
              Sign in to your account
            </p>
            <div className="mt-3 flex items-center justify-center gap-1.5" aria-hidden="true">
              <span className="w-9 h-[3px] rounded-full bg-gradient-to-r from-[#4F46E5] to-[#7C3AED]" />
              <span className="w-1.5 h-[3px] rounded-full bg-[#7C3AED]" />
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4" style={{ transform: 'translateZ(22px)' }}>
            {/* 3D Porcelain Pill Input — Email or User ID */}
            <div className="flex items-center gap-3 rounded-full bg-white px-3.5 py-2 shadow-[0_10px_24px_-6px_rgba(79,70,229,0.14),inset_0_2px_4px_rgba(241,245,249,0.9)] ring-1 ring-slate-200/80 focus-within:ring-2 focus-within:ring-violet-600 focus-within:-translate-y-0.5 transition-all">
              <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#7C3AED] via-[#5B21B6] to-[#3730A3] text-white flex items-center justify-center shadow-[0_6px_14px_rgba(91,33,182,0.34),inset_0_1px_1px_rgba(255,255,255,0.45)] shrink-0">
                <Mail className="w-4 h-4" />
              </span>
              <input
                type="text"
                required
                aria-label="Email or User ID"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="Email or User ID"
                className="w-full bg-transparent pr-2 py-1.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
              />
            </div>

            {/* 3D Porcelain Pill Input — Password */}
            <div className="flex items-center gap-3 rounded-full bg-white px-3.5 py-2 shadow-[0_10px_24px_-6px_rgba(79,70,229,0.14),inset_0_2px_4px_rgba(241,245,249,0.9)] ring-1 ring-slate-200/80 focus-within:ring-2 focus-within:ring-violet-600 focus-within:-translate-y-0.5 transition-all">
              <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#7C3AED] via-[#5B21B6] to-[#3730A3] text-white flex items-center justify-center shadow-[0_6px_14px_rgba(91,33,182,0.34),inset_0_1px_1px_rgba(255,255,255,0.45)] shrink-0">
                <Lock className="w-4 h-4" />
              </span>
              <input
                type={showPassword ? 'text' : 'password'}
                required
                aria-label="Password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                className="w-full bg-transparent py-1.5 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="p-1.5 rounded-full text-violet-700 hover:bg-violet-50 transition-colors cursor-pointer shrink-0"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            {/* Remember me */}
            <div className="flex items-center justify-start px-2 pt-0.5">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 accent-violet-700 cursor-pointer"
                />
                <span>Remember me</span>
              </label>
            </div>

            {/* 3D Tactile Embossed Sign In Button */}
            <div className="pt-2">
              <button
                type="submit"
                disabled={loading}
                className="w-full max-w-[235px] mx-auto flex items-center justify-center gap-2 py-3 px-6 rounded-full bg-gradient-to-r from-[#4F46E5] via-[#6D28D9] to-[#7C3AED] border-b-4 border-[#312E81] hover:brightness-110 active:border-b-0 active:translate-y-1 text-white text-xs sm:text-sm font-bold tracking-wider uppercase shadow-[0_16px_30px_-8px_rgba(91,33,182,0.52),inset_0_1px_1px_rgba(255,255,255,0.45)] transition-all disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                Sign In
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
