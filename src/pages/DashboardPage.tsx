import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bot,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  QrCode,
  ScanLine,
  ShieldAlert,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { dashboardService, getInvitationStatus } from '../services';
import { formatISTDate, formatISTTime } from '../utils/time';
import { StatusBadge } from '../components/StatusBadge';

type DashboardSnapshot = Awaited<ReturnType<typeof dashboardService.getSnapshot>>;

export function DashboardPage() {
  const { currentUser, dataVersion, setTaraDrawerOpen } = useApp();
  const [data, setData] = useState<DashboardSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const snap = await dashboardService.getSnapshot();
        if (active) {
          setData(snap);
          setError(null);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Unable to load dashboard.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [dataVersion]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-xl border border-slate-200 bg-white" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-28 animate-pulse rounded-xl border border-slate-200 bg-white"
            />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data || !currentUser) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        {error ?? 'Dashboard data unavailable.'}
      </div>
    );
  }

  const deptMap = new Map(data.departments.map((d) => [d.id, d.name]));
  const empMap = new Map(data.employees.map((e) => [e.id, e]));
  const today = data.today;

  const todayShifts = data.shifts.filter(
    (s) => s.date === today && s.status !== 'Cancelled'
  );
  const todayAttendance = data.attendanceRecords.filter((r) => r.date === today);
  const presentTodayIds = new Set(
    todayAttendance
      .filter((r) => r.status === 'Verified' || r.status === 'Approved by Exception')
      .map((r) => r.employeeId)
  );
  const scheduledTodayEmpIds = new Set(
    todayShifts.map((s) => s.assignedEmployeeId).filter(Boolean) as string[]
  );
  const absentTodayCount = [...scheduledTodayEmpIds].filter(
    (id) => !presentTodayIds.has(id)
  ).length;

  const pendingExceptions = data.attendanceExceptions.filter(
    (e) => e.status === 'Pending Review'
  );
  const pendingLeaves = data.leaveRequests.filter((l) => l.status === 'Pending');
  const openEmergencies = data.emergencyRequests.filter(
    (r) => r.status === 'Open'
  );
  const fatigueAlerts = data.workloadAssessments.filter(
    (w) => w.category === 'High' || w.category === 'Watch'
  );
  const pendingInvitations = data.invitations.filter(
    (i) => getInvitationStatus(i) === 'Pending'
  );

  // Header Banner with prominent CareGrid logo on Dashboard
  const headerBanner = (
    <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center">
      <div className="flex items-center gap-4">
        <img
          src="/assets/aistudio/image_3a807e0e.png"
          alt="CareGrid Logo"
          className="h-14 w-auto shrink-0 rounded-lg object-contain"
          referrerPolicy="no-referrer"
        />
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900">
            Welcome, {currentUser.fullName}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500">
            {currentUser.employeeId} · {currentUser.role} ·{' '}
            {deptMap.get(currentUser.departmentId) ?? 'Hospital'} ·{' '}
            {formatISTDate(today)}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        {(currentUser.role === 'Hospital Admin' ||
          currentUser.role === 'Duty Manager') && (
          <Link
            to="/attendance/qr"
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
          >
            <QrCode className="h-4 w-4 text-teal-400" aria-hidden="true" />
            <span>Open Attendance QR</span>
          </Link>
        )}
        <Link
          to="/attendance"
          className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-teal-800 whitespace-nowrap"
        >
          <ScanLine className="h-4 w-4" aria-hidden="true" />
          <span>Scan to Mark Attendance</span>
        </Link>
      </div>
    </div>
  );

  // 1. HOSPITAL ADMIN DASHBOARD
  if (currentUser.role === 'Hospital Admin') {
    const activeEmployees = data.employees.filter(
      (e) => e.employmentStatus === 'Active'
    );
    const pendingApprovals = pendingExceptions.length + pendingLeaves.length;

    return (
      <div className="space-y-6">
        {headerBanner}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <MetricCard
            label="Total Employees"
            value={data.employees.length}
            subtext={`${activeEmployees.length} active`}
            to="/employees"
          />
          <MetricCard
            label="Departments"
            value={data.departments.length}
            subtext="Clinical, allied & support"
            to="/departments"
          />
          <MetricCard
            label="Active Staff"
            value={activeEmployees.length}
            subtext="Verified accounts"
            to="/employees"
          />
          <MetricCard
            label="Today's Attendance"
            value={presentTodayIds.size}
            subtext={`of ${scheduledTodayEmpIds.size} scheduled today`}
            to="/attendance/records"
          />
          <MetricCard
            label="Pending Invitations"
            value={pendingInvitations.length}
            subtext="Awaiting onboarding"
            to="/invitations"
          />
          <MetricCard
            label="Pending Approvals"
            value={pendingApprovals}
            subtext={`${pendingExceptions.length} ${
              pendingExceptions.length === 1 ? 'exception' : 'exceptions'
            } · ${pendingLeaves.length} leave`}
            to="/attendance/exceptions"
          />
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          {/* Today's Shift Overview */}
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Today&apos;s Shift Overview
              </h2>
              <Link
                to="/shifts"
                className="text-xs font-semibold text-teal-700 hover:underline"
              >
                View schedule
              </Link>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-3 text-center">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Scheduled</p>
                <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                  {todayShifts.filter((s) => s.status === 'Scheduled').length}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Uncovered</p>
                <p className="mt-1 text-2xl font-bold text-rose-700 tabular-nums">
                  {todayShifts.filter((s) => s.status === 'Uncovered').length}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Open Emergencies</p>
                <p className="mt-1 text-2xl font-bold text-amber-700 tabular-nums">
                  {openEmergencies.length}
                </p>
              </div>
            </div>

            <div className="mt-4 divide-y divide-slate-100">
              {todayShifts.slice(0, 6).map((s) => {
                const emp = s.assignedEmployeeId
                  ? empMap.get(s.assignedEmployeeId)
                  : null;
                return (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-3 py-2.5 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        {emp ? `${emp.fullName} (${emp.employeeId})` : 'Uncovered'}
                      </p>
                      <p className="text-slate-500">
                        {deptMap.get(s.departmentId)} · {s.shiftType} (
                        {formatISTTime(s.startTime)}–{formatISTTime(s.endTime)})
                      </p>
                    </div>
                    <StatusBadge label={s.status} />
                  </div>
                );
              })}
            </div>
          </section>

          {/* Recent Audit Activity */}
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Recent Audit Activity
              </h2>
              <Link
                to="/audit-log"
                className="text-xs font-semibold text-teal-700 hover:underline"
              >
                Full audit log
              </Link>
            </div>
            <div className="mt-4 divide-y divide-slate-100">
              {data.auditLogs.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  No audit activity recorded.
                </p>
              ) : (
                data.auditLogs.slice(0, 7).map((log) => (
                  <div key={log.id} className="py-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {log.action}
                      </span>
                      <span className="text-slate-400 tabular-nums">
                        {formatISTDate(log.timestamp)} ·{' '}
                        {formatISTTime(log.timestamp)}
                      </span>
                    </div>
                    <p className="mt-0.5 text-slate-600">{log.summary}</p>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      By {log.actorName} ({log.actorRole})
                    </p>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    );
  }

  // 2. DUTY MANAGER DASHBOARD
  if (currentUser.role === 'Duty Manager') {
    const sortedPendingLeaves = [...pendingLeaves].sort((a, b) =>
      a.urgent === b.urgent ? 0 : a.urgent ? -1 : 1
    );

    return (
      <div className="space-y-6">
        {headerBanner}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <MetricCard
            label="Present Today"
            value={presentTodayIds.size}
            subtext={`${absentTodayCount} scheduled not yet scanned`}
            to="/attendance/records"
          />
          <MetricCard
            label="Exceptions Waiting"
            value={pendingExceptions.length}
            subtext="Needs verification review"
            to="/attendance/exceptions"
          />
          <MetricCard
            label="Today's Shifts"
            value={todayShifts.length}
            subtext={`${todayShifts.filter((s) => s.status === 'Uncovered').length} uncovered`}
            to="/shifts"
          />
          <MetricCard
            label="Pending Leave"
            value={pendingLeaves.length}
            subtext={`${pendingLeaves.filter((l) => l.urgent).length} urgent`}
            to="/leave"
          />
          <MetricCard
            label="Emergency Requests"
            value={openEmergencies.length}
            subtext="Open coverage gaps"
            to="/emergency"
          />
          <MetricCard
            label="Fatigue Alerts"
            value={fatigueAlerts.length}
            subtext="High & Watch workload"
            to="/workload"
          />
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          {/* Open Emergency Requests & Replacement Candidates */}
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Emergency Staffing &amp; Coverage Gaps
              </h2>
              <Link
                to="/emergency"
                className="text-xs font-semibold text-teal-700 hover:underline"
              >
                Manage requests
              </Link>
            </div>
            <div className="mt-4 space-y-3">
              {openEmergencies.length === 0 ? (
                <p className="py-4 text-center text-xs text-slate-500">
                  No open emergency staffing requests.
                </p>
              ) : (
                openEmergencies.map((req) => (
                  <div
                    key={req.id}
                    className="flex flex-col justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50/40 p-3.5 sm:flex-row sm:items-center"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <StatusBadge label="Open" />
                        <span className="text-xs font-semibold text-slate-900">
                          {deptMap.get(req.departmentId)} · {req.requiredRole}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600">
                        {formatISTDate(req.date)} ({formatISTTime(req.startTime)}–
                        {formatISTTime(req.endTime)}) · {req.reason}
                      </p>
                    </div>
                    <Link
                      to={`/emergency/${req.id}/candidates`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
                    >
                      <span>View Candidates</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                ))
              )}
            </div>

            <div className="mt-5 border-t border-slate-100 pt-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">
                  Department Staffing Snapshot (Today)
                </h3>
                <Link
                  to="/departments"
                  className="text-xs font-semibold text-teal-700 hover:underline"
                >
                  All 20 departments
                </Link>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
                {data.departments.slice(0, 6).map((dept) => {
                  const deptShifts = todayShifts.filter(
                    (s) => s.departmentId === dept.id
                  );
                  const deptPresent = todayAttendance.filter(
                    (r) =>
                      r.departmentId === dept.id &&
                      (r.status === 'Verified' ||
                        r.status === 'Approved by Exception')
                  ).length;
                  return (
                    <Link
                      key={dept.id}
                      to={`/departments/${dept.id}`}
                      className="rounded-lg border border-slate-200 p-2.5 transition-colors hover:bg-slate-50"
                    >
                      <p className="truncate text-xs font-semibold text-slate-900">
                        {dept.name}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 tabular-nums">
                        {deptPresent} present / {deptShifts.length} shifts
                      </p>
                    </Link>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Pending Leave (Urgent first) + Attendance Exceptions + Fatigue Alerts */}
          <div className="space-y-6">
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900">
                  Pending Leave &amp; Sick Requests
                </h2>
                <Link
                  to="/leave"
                  className="text-xs font-semibold text-teal-700 hover:underline"
                >
                  Review queue
                </Link>
              </div>
              <div className="mt-3 divide-y divide-slate-100">
                {sortedPendingLeaves.length === 0 ? (
                  <p className="py-4 text-center text-xs text-slate-500">
                    No pending leave requests.
                  </p>
                ) : (
                  sortedPendingLeaves.slice(0, 4).map((l) => {
                    const emp = empMap.get(l.employeeId);
                    return (
                      <div
                        key={l.id}
                        className="flex items-center justify-between gap-2 py-2.5 text-xs"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900">
                              {emp?.fullName ?? l.employeeId}
                            </span>
                            {l.urgent && <StatusBadge label="Urgent" />}
                          </div>
                          <p className="mt-0.5 text-slate-500">
                            {deptMap.get(l.departmentId)} · {l.leaveType} (
                            {formatISTDate(l.startDate)})
                          </p>
                        </div>
                        <Link
                          to="/leave"
                          className="font-semibold text-teal-700 hover:underline"
                        >
                          Review
                        </Link>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900">
                  Fatigue Alerts &amp; Exceptions Waiting
                </h2>
                <Link
                  to="/workload"
                  className="text-xs font-semibold text-teal-700 hover:underline"
                >
                  Workload view
                </Link>
              </div>
              <div className="mt-3 space-y-2.5">
                {fatigueAlerts.slice(0, 3).map((w) => {
                  const emp = empMap.get(w.employeeId);
                  return (
                    <div
                      key={w.employeeId}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 p-2.5 text-xs"
                    >
                      <div>
                        <p className="font-semibold text-slate-900">
                          {emp?.fullName} ({emp?.employeeId})
                        </p>
                        <p className="text-slate-500">
                          {emp ? deptMap.get(emp.departmentId) : ''} · Score{' '}
                          <span className="font-semibold tabular-nums">
                            {w.score}
                          </span>
                        </p>
                      </div>
                      <StatusBadge label={w.category} />
                    </div>
                  );
                })}
                {pendingExceptions.slice(0, 2).map((exc) => {
                  const emp = empMap.get(exc.employeeId);
                  return (
                    <Link
                      key={exc.id}
                      to="/attendance/exceptions"
                      className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/50 p-2.5 text-xs hover:bg-amber-50"
                    >
                      <div>
                        <p className="font-semibold text-slate-900">
                          Exception: {emp?.fullName} ({emp?.employeeId})
                        </p>
                        <p className="text-slate-600">{exc.failureSummary}</p>
                      </div>
                      <StatusBadge label="Pending Review" />
                    </Link>
                  );
                })}
              </div>
            </section>
          </div>
        </div>
      </div>
    );
  }

  // 3. DEPARTMENT HEAD DASHBOARD
  if (currentUser.role === 'Department Head') {
    const myDeptName = deptMap.get(currentUser.departmentId) ?? 'Department';
    const activeDeptStaff = data.employees.filter(
      (e) => e.employmentStatus === 'Active'
    );

    return (
      <div className="space-y-6">
        {headerBanner}

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <MetricCard
            label={`${myDeptName} Headcount`}
            value={activeDeptStaff.length}
            subtext="Active department staff"
            to={`/departments/${currentUser.departmentId}`}
          />
          <MetricCard
            label="Present Today"
            value={presentTodayIds.size}
            subtext={`of ${scheduledTodayEmpIds.size} scheduled today`}
            to="/attendance/records"
          />
          <MetricCard
            label="Today's Shifts"
            value={todayShifts.length}
            subtext={`${todayShifts.filter((s) => s.status === 'Uncovered').length} uncovered`}
            to="/shifts"
          />
          <MetricCard
            label="Workload Watch/High"
            value={fatigueAlerts.length}
            subtext="In your department"
            to="/workload"
          />
          <MetricCard
            label="Unread Notifications"
            value={data.notifications.filter((n) => !n.read).length}
            subtext="Alerts & updates"
            to="/notifications"
          />
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                {myDeptName} Staff &amp; Today&apos;s Availability
              </h2>
              <Link
                to="/shifts"
                className="text-xs font-semibold text-teal-700 hover:underline"
              >
                Manage shifts
              </Link>
            </div>
            <div className="mt-4 divide-y divide-slate-100">
              {activeDeptStaff.map((emp) => {
                const shiftToday = todayShifts.find(
                  (s) => s.assignedEmployeeId === emp.id
                );
                const checkedIn = presentTodayIds.has(emp.id);
                return (
                  <div
                    key={emp.id}
                    className="flex items-center justify-between gap-3 py-2.5 text-xs"
                  >
                    <div>
                      <p className="font-semibold text-slate-900">
                        {emp.fullName} ({emp.employeeId})
                      </p>
                      <p className="text-slate-500">
                        {emp.role} · {emp.specialty}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-slate-600">
                        {shiftToday
                          ? `${shiftToday.shiftType} (${formatISTTime(
                              shiftToday.startTime
                            )})`
                          : 'Off today'}
                      </span>
                      {checkedIn && <StatusBadge label="Verified" />}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Department Alerts &amp; Open Coverage
              </h2>
              <Link
                to="/emergency"
                className="text-xs font-semibold text-teal-700 hover:underline"
              >
                Emergency staffing
              </Link>
            </div>
            <div className="mt-4 space-y-3">
              {openEmergencies.map((req) => (
                <div
                  key={req.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50/40 p-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      Open: {req.requiredRole} ({formatISTDate(req.date)})
                    </p>
                    <p className="text-slate-600">{req.reason}</p>
                  </div>
                  <Link
                    to={`/emergency/${req.id}/candidates`}
                    className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white hover:bg-teal-800 whitespace-nowrap"
                  >
                    Candidates
                  </Link>
                </div>
              ))}
              {data.notifications.slice(0, 5).map((n) => (
                <Link
                  key={n.id}
                  to={n.linkTo}
                  className="block rounded-lg border border-slate-200 p-3 text-xs hover:bg-slate-50"
                >
                  <div className="flex items-center justify-between">
                    <StatusBadge label={n.tier} />
                    <span className="text-slate-400 tabular-nums">
                      {formatISTTime(n.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1.5 font-semibold text-slate-900">{n.title}</p>
                  <p className="mt-0.5 text-slate-600">{n.message}</p>
                </Link>
              ))}
            </div>
          </section>
        </div>
      </div>
    );
  }

  // 4. STAFF DASHBOARD (Doctor, Nurse, Allied Medical Staff, Corporate/Operations Staff)
  const myTodayShift = todayShifts[0] ?? null;
  const myUpcomingShifts = data.shifts
    .filter((s) => s.date > today && s.status === 'Scheduled')
    .slice(0, 5);
  const myOpenCheckIn = data.attendanceRecords.find(
    (r) =>
      r.action === 'Check-in' &&
      r.checkOutTime === null &&
      (r.status === 'Verified' || r.status === 'Approved by Exception')
  );

  return (
    <div className="space-y-6">
      {headerBanner}

      {/* Big "Scan to Mark Attendance" Card */}
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex flex-col justify-between rounded-xl border border-teal-200 bg-white p-6 lg:col-span-2">
          <div className="flex flex-col items-start justify-between gap-4 sm:flex-row">
            <div>
              <p className="text-xs font-semibold text-teal-700">
                Attendance Status
              </p>
              <h2 className="mt-1 text-xl font-bold text-slate-900">
                {myOpenCheckIn
                  ? `Checked in since ${formatISTTime(myOpenCheckIn.timestamp)}`
                  : 'Checked out'}
              </h2>
              <p className="mt-1.5 text-sm text-slate-600">
                {myTodayShift
                  ? `Today's shift: ${myTodayShift.shiftType} (${formatISTTime(
                      myTodayShift.startTime
                    )} – ${formatISTTime(myTodayShift.endTime)}) in ${deptMap.get(
                      myTodayShift.departmentId
                    )}`
                  : 'No shift scheduled for today.'}
              </p>
            </div>
            <StatusBadge
              label={myOpenCheckIn ? 'Active' : 'Scheduled'}
              tone={myOpenCheckIn ? 'success' : 'neutral'}
            />
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <Link
              to="/attendance"
              className="inline-flex min-h-12 items-center justify-center gap-2.5 rounded-xl bg-teal-700 px-6 py-3 text-base font-semibold text-white transition-colors hover:bg-teal-800"
            >
              <ScanLine className="h-5 w-5" aria-hidden="true" />
              <span>Scan to Mark Attendance</span>
            </Link>

            <button
              type="button"
              onClick={() => setTaraDrawerOpen(true)}
              className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Bot className="h-4 w-4 text-teal-700" aria-hidden="true" />
              <span>Ask TARA</span>
            </button>
          </div>
        </div>

        {/* Profile Summary */}
        <div className="rounded-xl border border-slate-200 bg-white p-6">
          <h2 className="text-base font-semibold text-slate-900">
            My Profile Summary
          </h2>
          <dl className="mt-4 space-y-2.5 text-xs">
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Employee ID</dt>
              <dd className="font-semibold text-slate-900 tabular-nums">
                {currentUser.employeeId}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Role</dt>
              <dd className="font-semibold text-slate-900">{currentUser.role}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Department</dt>
              <dd className="font-semibold text-slate-900">
                {deptMap.get(currentUser.departmentId)}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Specialty</dt>
              <dd className="font-semibold text-slate-900">
                {currentUser.specialty}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-slate-500">Email</dt>
              <dd className="font-medium text-slate-700">{currentUser.email}</dd>
            </div>
          </dl>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Upcoming Shifts */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Upcoming Shifts
            </h2>
            <Link
              to="/shifts"
              className="text-xs font-semibold text-teal-700 hover:underline"
            >
              All shifts
            </Link>
          </div>
          <div className="mt-4 divide-y divide-slate-100">
            {myUpcomingShifts.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500">
                No upcoming shifts scheduled.
              </p>
            ) : (
              myUpcomingShifts.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between py-2.5 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900 tabular-nums">
                      {formatISTDate(s.date)} · {s.shiftType}
                    </p>
                    <p className="text-slate-500 tabular-nums">
                      {formatISTTime(s.startTime)} – {formatISTTime(s.endTime)}
                    </p>
                  </div>
                  <StatusBadge label={s.status} />
                </div>
              ))
            )}
          </div>
        </section>

        {/* Recent Attendance History */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Recent Attendance
            </h2>
            <Link
              to="/attendance"
              className="text-xs font-semibold text-teal-700 hover:underline"
            >
              View details
            </Link>
          </div>
          <div className="mt-4 divide-y divide-slate-100">
            {data.attendanceRecords.slice(0, 5).map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between py-2.5 text-xs"
              >
                <div>
                  <p className="font-semibold text-slate-900 tabular-nums">
                    {formatISTDate(r.date)} · {r.action}
                  </p>
                  <p className="text-slate-500 tabular-nums">
                    {formatISTTime(r.timestamp)} · {r.attendancePoint}
                  </p>
                </div>
                <StatusBadge label={r.status} />
              </div>
            ))}
          </div>
        </section>

        {/* Leave Requests & Notifications */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Leave &amp; Notifications
            </h2>
            <Link
              to="/leave"
              className="text-xs font-semibold text-teal-700 hover:underline"
            >
              Request leave
            </Link>
          </div>
          <div className="mt-4 space-y-2.5">
            {data.leaveRequests.slice(0, 2).map((l) => (
              <div
                key={l.id}
                className="flex items-center justify-between rounded-lg border border-slate-200 p-2.5 text-xs"
              >
                <div>
                  <p className="font-semibold text-slate-900">{l.leaveType}</p>
                  <p className="text-slate-500 tabular-nums">
                    {formatISTDate(l.startDate)} – {formatISTDate(l.endDate)}
                  </p>
                </div>
                <StatusBadge label={l.status} />
              </div>
            ))}
            {data.notifications.slice(0, 3).map((n) => (
              <Link
                key={n.id}
                to={n.linkTo}
                className="block rounded-lg border border-slate-100 bg-slate-50 p-2.5 text-xs hover:bg-slate-100"
              >
                <p className="font-semibold text-slate-900">{n.title}</p>
                <p className="mt-0.5 line-clamp-1 text-slate-600">{n.message}</p>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function MetricCard({
  label,
  value,
  subtext,
  to,
}: {
  label: string;
  value: number;
  subtext: string;
  to: string;
}) {
  return (
    <Link
      to={to}
      className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-teal-300"
    >
      <span className="text-xs font-medium text-slate-500">{label}</span>
      <span className="mt-2 text-2xl font-bold text-slate-900 tabular-nums">
        {value}
      </span>
      <span className="mt-1 text-xs text-slate-500">{subtext}</span>
    </Link>
  );
}
