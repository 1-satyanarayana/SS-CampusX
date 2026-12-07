import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, LayoutGrid, X, GraduationCap, ChevronRight } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';

export interface NavItem {
  label: string;
  to: string;
  icon: React.ReactNode;
}

const PORTAL_ROOTS = new Set(['/superhost', '/admin', '/staff', '/student']);

export function PortalLayout({
  portalTitle,
  navItems,
  children,
}: {
  portalTitle: string;
  navItems: NavItem[];
  children: React.ReactNode;
}) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [bottomMenuOpen, setBottomMenuOpen] = useState(false);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const isRouteActive = (to: string) =>
    PORTAL_ROOTS.has(to)
      ? location.pathname === to
      : location.pathname === to || location.pathname.startsWith(`${to}/`);

  const brandName = user?.organization?.company_name || 'SS Campus LMS';
  const portalSubText = String(user?.settings?.portal_sub_text || '').trim();
  const brandLogo = user?.organization?.company_logo_url;
  const userInitials = (user?.profile?.full_name || user?.email || 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  // On Tablet & Mobile bottom bar: show all if <= 5, or first 4 + "More" sheet button
  const hasOverflow = navItems.length > 5;
  const primaryBottomItems = hasOverflow ? navItems.slice(0, 4) : navItems;

  return (
    <div className="min-h-dvh w-full overflow-x-clip flex bg-transparent">
      {/* PC / Desktop Fixed Sidebar (>= 1024px — locked in place on scroll) */}
      <aside className="hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:w-68 bg-gradient-to-b from-[#0B1730] via-[#0F1E3D] to-[#162B56] text-white shrink-0 border-r border-white/10 shadow-xl">
        <div className="px-5 py-5 border-b border-white/10 flex items-center gap-3">
          {brandLogo ? (
            <img src={brandLogo} alt={brandName} className="w-10 h-10 rounded-xl object-cover bg-white p-0.5 shadow" />
          ) : (
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-violet-950/50">
              <GraduationCap className="w-5 h-5 text-white" />
            </div>
          )}
          <div className="min-w-0">
            <p className="text-sm font-bold tracking-tight truncate">{brandName}</p>
            <p className="text-[11px] text-violet-300 font-medium truncate">{portalTitle}</p>
          </div>
        </div>

        <nav className="flex-1 p-3.5 space-y-1.5 overflow-y-auto">
          {navItems.map((item) => {
            const active = isRouteActive(item.to);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`group flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all duration-150 ${
                  active
                    ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-md shadow-violet-950/40'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span className={active ? 'text-white' : 'text-violet-300/80 group-hover:text-white'}>
                    {item.icon}
                  </span>
                  <span className="truncate">{item.label}</span>
                </span>
                {active && <ChevronRight className="w-4 h-4 text-violet-200 shrink-0" />}
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 bg-black/15">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-9 h-9 rounded-full bg-violet-600/30 border border-violet-400/40 flex items-center justify-center text-xs font-bold text-violet-100 shrink-0">
              {userInitials}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate">{user?.profile?.full_name}</p>
              <p className="text-[11px] text-slate-400 truncate">{user?.email}</p>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-white/10 hover:bg-rose-600 text-xs font-semibold transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-68">
        {/* Glass Top Header (PC, Tablet & Mobile) */}
        <header className="sticky top-0 z-30 bg-white/85 backdrop-blur-md border-b border-slate-200/80 px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="lg:hidden shrink-0">
              {brandLogo ? (
                <img src={brandLogo} alt={brandName} className="w-9 h-9 rounded-xl object-cover border border-slate-200" />
              ) : (
                <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#0F1E3D] to-violet-700 flex items-center justify-center text-white shadow-sm">
                  <GraduationCap className="w-5 h-5" />
                </div>
              )}
            </div>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-[#0F1E3D] tracking-tight truncate">
                {user?.role === 'student' ? brandName : portalTitle}
              </h1>
              {user?.role === 'student' ? (
                portalSubText && <p className="text-xs text-slate-500 truncate">{portalSubText}</p>
              ) : (
                <p className="text-xs text-slate-500 truncate">
                  {portalSubText ? `${brandName} • ${portalSubText}` : brandName}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="px-3 py-1 rounded-full text-xs font-semibold bg-violet-50 text-violet-700 border border-violet-200 capitalize">
              {user?.role.replace('_', ' ')}
            </span>
            <button
              onClick={handleLogout}
              title="Sign Out"
              className="lg:hidden p-2 rounded-xl border border-slate-200 bg-white text-slate-600 hover:text-rose-600 hover:border-rose-200 transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1800px] mx-auto px-3 sm:px-5 lg:px-8 py-4 sm:py-6 pb-28 lg:pb-8 min-w-0 overflow-x-hidden">{children}</main>

        {/* Tablet & Mobile Bottom Navigation Sheet ("More" Menu) */}
        {bottomMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex flex-col justify-end">
            <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs" onClick={() => setBottomMenuOpen(false)} />
            <div className="relative z-10 bg-white rounded-t-3xl border-t border-slate-200 shadow-2xl p-5 safe-bottom-pad max-h-[80vh] overflow-y-auto">
              <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto mb-4" />
              <div className="flex items-center justify-between mb-4">
                <div>
                  <p className="text-sm font-bold text-[#0F1E3D]">{brandName}</p>
                  <p className="text-xs text-slate-500">{user?.profile?.full_name} • {user?.email}</p>
                </div>
                <button
                  onClick={() => setBottomMenuOpen(false)}
                  className="p-2 rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 mb-4">
                {navItems.map((item) => {
                  const active = isRouteActive(item.to);
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      onClick={() => setBottomMenuOpen(false)}
                      className={`flex items-center gap-2.5 p-3 rounded-2xl border text-xs font-semibold transition-all ${
                        active
                          ? 'bg-violet-600 text-white border-violet-600 shadow-sm'
                          : 'bg-slate-50 text-[#0F1E3D] border-slate-200 hover:border-violet-300'
                      }`}
                    >
                      <span className={active ? 'text-white' : 'text-violet-700'}>{item.icon}</span>
                      <span className="truncate">{item.label}</span>
                    </Link>
                  );
                })}
              </div>

              <button
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl bg-rose-50 text-rose-700 border border-rose-200 text-sm font-semibold cursor-pointer"
              >
                <LogOut className="w-4 h-4" /> Sign Out
              </button>
            </div>
          </div>
        )}

        {/* Tablet & Mobile Fixed Bottom Navigation Bar (< 1024px) */}
        <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-lg border-t border-slate-200/90 shadow-[0_-6px_24px_-6px_rgba(15,30,61,0.12)] safe-bottom-pad">
          <div className="max-w-2xl mx-auto flex items-stretch justify-around px-1.5 pt-1.5 pb-1">
            {primaryBottomItems.map((item) => {
              const active = isRouteActive(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={() => setBottomMenuOpen(false)}
                  className={`relative flex-1 flex flex-col items-center justify-center gap-1 py-1.5 px-1 rounded-2xl transition-all min-h-[52px] ${
                    active ? 'text-violet-700' : 'text-slate-500 hover:text-[#0F1E3D]'
                  }`}
                >
                  {active && (
                    <span className="absolute top-0 w-7 h-1 rounded-full bg-violet-600" />
                  )}
                  <span className={`p-1.5 rounded-xl transition-colors ${active ? 'bg-violet-100 text-violet-700' : ''}`}>
                    {item.icon}
                  </span>
                  <span className="text-[11px] font-semibold truncate max-w-[74px] sm:max-w-[96px]">
                    {item.label}
                  </span>
                </Link>
              );
            })}

            {hasOverflow && (
              <button
                type="button"
                onClick={() => setBottomMenuOpen((v) => !v)}
                className={`relative flex-1 flex flex-col items-center justify-center gap-1 py-1.5 px-1 rounded-2xl transition-all min-h-[52px] cursor-pointer ${
                  bottomMenuOpen ? 'text-violet-700' : 'text-slate-500 hover:text-[#0F1E3D]'
                }`}
              >
                <span className={`p-1.5 rounded-xl transition-colors ${bottomMenuOpen ? 'bg-violet-100 text-violet-700' : ''}`}>
                  <LayoutGrid className="w-4 h-4" />
                </span>
                <span className="text-[11px] font-semibold">Menu</span>
              </button>
            )}
          </div>
        </nav>
      </div>
    </div>
  );
}
