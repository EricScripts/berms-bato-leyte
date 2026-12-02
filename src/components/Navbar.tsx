import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  FileBarChart2,
  LayoutDashboard,
  LogOut,
  Menu,
  PhoneCall,
  Search,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { apiRequest, getStoredToken } from '../api/client';
import type { NotificationItem } from '../types';
import { formatManilaDate } from './Badges';

export function Navbar() {
  const { user, logout, bootstrap } = useAuth();
  const { showToast } = useToast();
  const location = useLocation();
  const navigate = useNavigate();

  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  useEffect(() => {
    if (!user) {
      setNotifications([]);
      return;
    }

    let cancelled = false;
    apiRequest<{ notifications: NotificationItem[] }>('/api/notifications')
      .then((res) => {
        if (!cancelled) setNotifications(res.notifications);
      })
      .catch(() => {});

    // Subscribe to real-time SSE notifications
    const token = getStoredToken();
    const url = token
      ? `/api/notifications/stream?token=${encodeURIComponent(token)}`
      : '/api/notifications/stream';
    const es = new EventSource(url, { withCredentials: true });

    es.addEventListener('notification', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as {
          id: number;
          type: string;
          title: string;
          message: string;
          incidentId: number | null;
          createdAt: string;
        };
        setNotifications((prev) => [
          {
            id: data.id,
            type: data.type,
            title: data.title,
            message: data.message,
            incident_id: data.incidentId,
            is_read: 0,
            created_at: data.createdAt,
          },
          ...prev,
        ]);
        showToast({ type: 'info', title: data.title, message: data.message });

        // Trigger browser notification if granted
        if ('Notification' in window && Notification.permission === 'granted') {
          new Notification(data.title, { body: data.message });
        }
      } catch {
        // ignore parse errors
      }
    });

    return () => {
      cancelled = true;
      es.close();
    };
  }, [user, showToast]);

  const markAllRead = async () => {
    try {
      await apiRequest('/api/notifications/mark-read', { method: 'POST', body: '{}' });
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
    } catch {
      // ignore
    }
  };

  const requestBrowserNotifications = async () => {
    if ('Notification' in window && Notification.permission === 'default') {
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        showToast({ type: 'success', title: 'Browser alerts enabled' });
      }
    }
  };

  const dashboardPath =
    user?.role === 'admin'
      ? '/admin'
      : user?.role === 'responder'
        ? '/responder'
        : user?.role === 'resident'
          ? '/resident'
          : '/login';

  const handleLogout = async () => {
    await logout();
    setMobileOpen(false);
    navigate('/');
  };

  const navLinkClass = (path: string) =>
    `px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
      location.pathname === path
        ? 'bg-white/15 text-white'
        : 'text-slate-200 hover:bg-white/10 hover:text-white'
    }`;

  return (
    <>
      <header className="no-print sticky top-0 z-40 border-b border-slate-800 bg-[#0F294A] text-white shadow-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3">
          {/* Brand */}
          <Link to="/" className="flex items-center gap-3">
            <img
              src="/berms-icon.png"
              alt="BERMS Logo"
              className="h-10 w-10 shrink-0 rounded-xl bg-white p-0.5 object-contain shadow-sm"
            />
            <div className="leading-tight">
              <div className="flex items-center gap-2">
                <span className="text-base font-extrabold tracking-tight sm:text-lg">BERMS</span>
                <span className="hidden rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider sm:inline-block">
                  Bato, Leyte
                </span>
              </div>
              <p className="text-[11px] text-slate-300">Emergency Response & Monitoring</p>
            </div>
          </Link>

          {/* Desktop Nav */}
          <nav className="hidden items-center gap-1 lg:flex">
            <Link to="/" className={navLinkClass('/')}>
              Home
            </Link>
            <Link to="/hotlines" className={navLinkClass('/hotlines')}>
              Emergency Hotlines
            </Link>
            <Link to="/track" className={navLinkClass('/track')}>
              Track Report
            </Link>
            {user && (
              <Link to={dashboardPath} className={navLinkClass(dashboardPath)}>
                Dashboard
              </Link>
            )}
            {user?.role === 'admin' && (
              <Link to="/reports" className={navLinkClass('/reports')}>
                Monthly Reports
              </Link>
            )}
          </nav>

          {/* Right Actions */}
          <div className="flex items-center gap-2">
            <Link
              to="/report"
              className="hidden items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-2 text-sm font-bold text-white shadow hover:bg-red-700 sm:inline-flex"
            >
              <AlertTriangle className="h-4 w-4" />
              Report Emergency
            </Link>

            {user ? (
              <div className="relative">
                <button
                  onClick={() => {
                    setNotifOpen((o) => !o);
                    requestBrowserNotifications();
                  }}
                  className="relative rounded-lg p-2 text-slate-200 hover:bg-white/10 hover:text-white"
                  aria-label="Notifications"
                >
                  <Bell className="h-5 w-5" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-xl border border-slate-200 bg-white text-slate-900 shadow-2xl sm:w-96">
                    <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                      <span className="text-sm font-bold text-slate-900">Notifications</span>
                      <button
                        onClick={markAllRead}
                        className="text-xs font-semibold text-blue-700 hover:underline"
                      >
                        Mark all read
                      </button>
                    </div>
                    <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                      {notifications.length === 0 ? (
                        <p className="p-4 text-center text-xs text-slate-500">No notifications yet.</p>
                      ) : (
                        notifications.slice(0, 20).map((n) => (
                          <div
                            key={n.id}
                            className={`px-4 py-3 text-xs ${n.is_read ? 'bg-white' : 'bg-blue-50/70'}`}
                          >
                            <p className="font-semibold text-slate-900">{n.title}</p>
                            <p className="mt-0.5 text-slate-600">{n.message}</p>
                            <p className="mt-1 text-[10px] text-slate-400">{formatManilaDate(n.created_at)}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : null}

            {user ? (
              <div className="hidden items-center gap-2 lg:flex">
                <Link
                  to={dashboardPath}
                  className="rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/20"
                >
                  {user.fullName.split(' ')[0]} ({user.role.toUpperCase()})
                </Link>
                <button
                  onClick={handleLogout}
                  className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white"
                  title="Sign out"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <Link
                to="/login"
                className="hidden rounded-lg border border-white/25 px-3 py-1.5 text-sm font-semibold text-white hover:bg-white/10 lg:inline-flex"
              >
                Sign In
              </Link>
            )}

            <button
              onClick={() => setMobileOpen((o) => !o)}
              className="rounded-lg p-2 text-slate-200 hover:bg-white/10 lg:hidden"
              aria-label="Menu"
            >
              {mobileOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="border-t border-slate-800 bg-[#0B1F3A] px-4 py-3 lg:hidden">
            <div className="flex flex-col gap-1">
              <Link to="/" onClick={() => setMobileOpen(false)} className={navLinkClass('/')}>
                Home
              </Link>
              <Link to="/report" onClick={() => setMobileOpen(false)} className="rounded-lg bg-red-600 px-3 py-2.5 text-sm font-bold text-white">
                Report Emergency Now
              </Link>
              <Link to="/hotlines" onClick={() => setMobileOpen(false)} className={navLinkClass('/hotlines')}>
                Emergency Hotlines ({bootstrap?.settings.nationalEmergencyHotline || '911'})
              </Link>
              <Link to="/track" onClick={() => setMobileOpen(false)} className={navLinkClass('/track')}>
                Track Report Status
              </Link>
              {user ? (
                <>
                  <Link to={dashboardPath} onClick={() => setMobileOpen(false)} className={navLinkClass(dashboardPath)}>
                    <span className="inline-flex items-center gap-2">
                      <LayoutDashboard className="h-4 w-4" />
                      {user.role.toUpperCase()} Dashboard
                    </span>
                  </Link>
                  {user.role === 'admin' && (
                    <Link to="/reports" onClick={() => setMobileOpen(false)} className={navLinkClass('/reports')}>
                      <span className="inline-flex items-center gap-2">
                        <FileBarChart2 className="h-4 w-4" />
                        Monthly & Yearly Reports
                      </span>
                    </Link>
                  )}
                  <button
                    onClick={handleLogout}
                    className="mt-1 flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium text-red-300 hover:bg-white/10"
                  >
                    <LogOut className="h-4 w-4" /> Sign Out ({user.fullName})
                  </button>
                </>
              ) : (
                <Link to="/login" onClick={() => setMobileOpen(false)} className={navLinkClass('/login')}>
                  Responder / Resident Sign In
                </Link>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Mobile Sticky Bottom Emergency Bar (always accessible without scrolling) */}
      <div className="no-print fixed bottom-0 left-0 right-0 z-40 grid grid-cols-3 border-t border-slate-200 bg-white shadow-[0_-4px_12px_rgba(0,0,0,0.08)] sm:hidden">
        <Link
          to="/report"
          className="flex flex-col items-center justify-center gap-0.5 bg-red-600 py-2.5 text-white"
        >
          <AlertTriangle className="h-5 w-5" />
          <span className="text-[11px] font-bold">Report SOS</span>
        </Link>
        <Link
          to="/hotlines"
          className="flex flex-col items-center justify-center gap-0.5 py-2.5 text-[#0F294A] hover:bg-slate-50"
        >
          <PhoneCall className="h-5 w-5 text-red-600" />
          <span className="text-[11px] font-semibold">Hotlines</span>
        </Link>
        <Link
          to="/track"
          className="flex flex-col items-center justify-center gap-0.5 py-2.5 text-[#0F294A] hover:bg-slate-50"
        >
          <Search className="h-5 w-5" />
          <span className="text-[11px] font-semibold">Track</span>
        </Link>
      </div>
    </>
  );
}
