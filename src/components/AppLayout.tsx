import React, { useMemo, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Bot,
  Building2,
  CalendarClock,
  CalendarRange,
  ClipboardCheck,
  FileText,
  History,
  Info,
  LayoutDashboard,
  LogOut,
  MailPlus,
  Menu,
  MessageSquareHeart,
  QrCode,
  ScanLine,
  Settings,
  ShieldAlert,
  Star,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { notificationService } from '../services';
import {
  canAccessKioskQR,
  canManageInvitations,
  canManageShifts,
  canViewAttendanceRecords,
  canViewAuditLog,
  canViewDepartments,
  canViewDirectory,
  canViewPatientFeedback,
  canViewReports,
  canViewWorkload,
  isManagerRole,
} from '../utils/permissions';
import { formatISTTime } from '../utils/time';
import { StatusBadge } from './StatusBadge';
import { TaraAssistantPanel } from './TaraAssistantPanel';

interface NavItem {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  visible: boolean;
}

export function AppLayout({ children }: { children: React.ReactNode }) {
  const {
    currentUser,
    settings,
    notifications,
    unreadCount,
    taraDrawerOpen,
    setTaraDrawerOpen,
    logout,
    refreshAll,
  } = useApp();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const navItems: NavItem[] = useMemo(() => {
    if (!currentUser) return [];
    const r = currentUser.role;
    return [
      { label: 'Dashboard', to: '/dashboard', icon: LayoutDashboard, visible: true },
      { label: 'Scan Attendance', to: '/attendance', icon: ScanLine, visible: true },
      {
        label: 'Kiosk QR Display',
        to: '/attendance/qr',
        icon: QrCode,
        visible: canAccessKioskQR(r),
      },
      {
        label: 'Attendance Records',
        to: '/attendance/records',
        icon: ClipboardCheck,
        visible: canViewAttendanceRecords(r),
      },
      {
        label: 'Attendance Exceptions',
        to: '/attendance/exceptions',
        icon: AlertTriangle,
        visible: isManagerRole(r),
      },
      { label: 'Shifts', to: '/shifts', icon: CalendarClock, visible: true },
      {
        label: 'Auto-Schedule (Draft)',
        to: '/shifts/auto-schedule',
        icon: CalendarRange,
        visible: canManageShifts(r),
      },
      { label: 'Leave & Sick', to: '/leave', icon: FileText, visible: true },
      {
        label: 'Workload Score',
        to: '/workload',
        icon: Activity,
        visible: canViewWorkload(r),
      },
      {
        label: 'Emergency Staffing',
        to: '/emergency',
        icon: ShieldAlert,
        visible: isManagerRole(r),
      },
      {
        label: 'Employees',
        to: '/employees',
        icon: Users,
        visible: canViewDirectory(r),
      },
      {
        label: 'Invitations',
        to: '/invitations',
        icon: MailPlus,
        visible: canManageInvitations(r),
      },
      {
        label: 'Departments',
        to: '/departments',
        icon: Building2,
        visible: canViewDepartments(r),
      },
      { label: 'Notifications', to: '/notifications', icon: Bell, visible: true },
      { label: 'Self-Review', to: '/self-review', icon: Star, visible: true },
      {
        label: 'Patient Feedback',
        to: '/patient-feedback',
        icon: MessageSquareHeart,
        visible: canViewPatientFeedback(r),
      },
      {
        label: 'Reports & Export',
        to: '/reports',
        icon: BarChart3,
        visible: canViewReports(r),
      },
      {
        label: 'Audit Log',
        to: '/audit-log',
        icon: History,
        visible: canViewAuditLog(r),
      },
      { label: 'TARA Assistant', to: '/tara', icon: Bot, visible: true },
      { label: 'Settings', to: '/settings', icon: Settings, visible: true },
      { label: 'About', to: '/about', icon: Info, visible: true },
    ].filter((item) => item.visible);
  }, [currentUser]);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const handleMarkAllRead = async () => {
    await notificationService.markAllRead();
    await refreshAll();
  };

  // Full-screen routes (Kiosk QR) can render cleanly with a minimal exit control
  if (location.pathname === '/attendance/qr') {
    return <>{children}</>;
  }

  return (
    <div className="flex min-h-screen bg-[#F4F7FA] text-slate-900">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5">
          <Link
            to="/dashboard"
            className="flex items-center gap-2.5 focus-visible:outline-2 focus-visible:outline-teal-600"
            onClick={() => setSidebarOpen(false)}
          >
            <img
              src="/assets/aistudio/image_3a807e0e.png"
              alt="CareGrid Logo"
              className="h-10 w-auto rounded-md object-contain"
              referrerPolicy="no-referrer"
            />
          </Link>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation menu"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <nav
          aria-label="Primary navigation"
          className="flex-1 space-y-0.5 overflow-y-auto px-3 py-3"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/attendance' || item.to === '/shifts'}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-teal-50 text-teal-900'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        {currentUser && (
          <div className="border-t border-slate-200 p-3">
            <div className="rounded-lg bg-slate-50 px-3 py-2.5">
              <p className="truncate text-sm font-semibold text-slate-900">
                {currentUser.fullName}
              </p>
              <p className="mt-0.5 truncate text-xs text-slate-500 tabular-nums">
                {currentUser.employeeId} · {currentUser.role}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>
        )}
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg border border-slate-200 p-2 text-slate-700 hover:bg-slate-50 lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900">
                {settings?.hospitalName ?? 'CareGrid City Hospital, Bengaluru'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Notification Bell + Panel */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label={`Notifications (${unreadCount} unread)`}
                className="relative flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              >
                <Bell className="h-4 w-4" aria-hidden="true" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[11px] font-semibold text-white tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white shadow-xl">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                    <span className="text-sm font-semibold text-slate-900">
                      Notifications
                    </span>
                    <div className="flex items-center gap-2">
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleMarkAllRead()}
                          className="text-xs font-medium text-teal-700 hover:underline"
                        >
                          Mark all read
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setNotifOpen(false)}
                        aria-label="Close notifications"
                        className="rounded p-1 text-slate-400 hover:text-slate-700"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                    {notifications.length === 0 ? (
                      <p className="p-4 text-center text-xs text-slate-500">
                        No notifications yet.
                      </p>
                    ) : (
                      notifications.slice(0, 6).map((n) => (
                        <Link
                          key={n.id}
                          to={n.linkTo}
                          onClick={() => {
                            void notificationService
                              .markRead(n.id)
                              .then(() => refreshAll());
                            setNotifOpen(false);
                          }}
                          className={`block px-4 py-3 transition-colors hover:bg-slate-50 ${
                            n.read ? 'bg-white' : 'bg-teal-50/40'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <StatusBadge label={n.tier} />
                            <span className="text-[11px] text-slate-400 tabular-nums">
                              {formatISTTime(n.createdAt)}
                            </span>
                          </div>
                          <p className="mt-1.5 text-xs font-semibold text-slate-900">
                            {n.title}
                          </p>
                          <p className="mt-0.5 line-clamp-2 text-xs text-slate-600">
                            {n.message}
                          </p>
                        </Link>
                      ))
                    )}
                  </div>
                  <div className="border-t border-slate-100 px-4 py-2.5 text-center">
                    <Link
                      to="/notifications"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs font-semibold text-teal-700 hover:underline"
                    >
                      View all notifications
                    </Link>
                  </div>
                </div>
              )}
            </div>

            {currentUser && (
              <Link
                to="/attendance"
                className="hidden items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-800 sm:inline-flex whitespace-nowrap shrink-0"
              >
                <ScanLine className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Mark Attendance</span>
              </Link>
            )}
          </div>
        </header>

        {/* Page Content */}
        <main className="mx-auto w-full max-w-[1360px] flex-1 p-4 pb-20 sm:p-6 sm:pb-24">
          {children}
        </main>
      </div>

      {/* Floating TARA Assistant Button (visible on every page except /tara) */}
      {location.pathname !== '/tara' && (
        <button
          type="button"
          onClick={() => setTaraDrawerOpen(true)}
          aria-label="Open TARA Assistant"
          className="fixed right-5 bottom-5 z-40 flex items-center gap-2 rounded-full bg-slate-900 px-4 py-3 text-sm font-semibold text-white shadow-lg transition-transform hover:scale-[1.02] hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600"
        >
          <Bot className="h-4 w-4 text-teal-400" aria-hidden="true" />
          <span>TARA</span>
        </button>
      )}

      {/* TARA Slide-Over Drawer */}
      {taraDrawerOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/40"
          role="dialog"
          aria-modal="true"
          aria-label="TARA Assistant Drawer"
        >
          <div className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
              <span className="text-xs font-semibold text-slate-500">
                CareGrid Workforce Assistant
              </span>
              <div className="flex items-center gap-2">
                <Link
                  to="/tara"
                  onClick={() => setTaraDrawerOpen(false)}
                  className="text-xs font-medium text-teal-700 hover:underline"
                >
                  Full page
                </Link>
                <button
                  type="button"
                  onClick={() => setTaraDrawerOpen(false)}
                  aria-label="Close TARA Assistant"
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1">
              <TaraAssistantPanel
                compact
                onNavigate={() => setTaraDrawerOpen(false)}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
