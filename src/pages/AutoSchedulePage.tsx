import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { autoScheduleService, employeeService } from '../services';
import type {
  AutoScheduleDraft,
  AutoScheduleDraftCell,
  AutoScheduleRole,
  AutoScheduleRoleMinimum,
  Department,
  Employee,
  RosterShiftType,
} from '../types/caregrid';
import {
  AUTO_SCHEDULE_ROLES,
  DEFAULT_AUTO_SCHEDULE_DEFAULTS,
  isWeekendIST,
  mapEmployeeToAutoScheduleRole,
  ROSTER_SHIFT_TYPES,
} from '../utils/autoScheduleRules';
import { formatISTDate, getDayOfWeekIST, getTodayIST } from '../utils/time';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function formatShortHeaderDate(dateStr: string): { dayName: string; shortDate: string; weekend: boolean } {
  const dow = getDayOfWeekIST(dateStr);
  const formatted = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
  }).format(new Date(`${dateStr}T12:00:00+05:30`));
  return {
    dayName: WEEKDAY_SHORT[dow],
    shortDate: formatted,
    weekend: isWeekendIST(dateStr),
  };
}

function buildDepartmentMinimums(
  deptId: string,
  employees: Employee[],
  defaults: AutoScheduleRoleMinimum[]
): AutoScheduleRoleMinimum[] {
  const rolesPresent = new Set(
    employees
      .filter(
        (e) =>
          e.departmentId === deptId &&
          e.employmentStatus === 'Active' &&
          e.accountStatus === 'Active'
      )
      .map((e) => mapEmployeeToAutoScheduleRole(e))
      .filter((r): r is AutoScheduleRole => r !== null)
  );

  const source =
    defaults && defaults.length > 0 ? defaults : DEFAULT_AUTO_SCHEDULE_DEFAULTS;

  return AUTO_SCHEDULE_ROLES.map((role) => {
    const def = source.find((d) => d.role === role) ?? {
      role,
      Morning: 1,
      Evening: 1,
      Night: role === 'Allied Medical Staff' ? 0 : 1,
    };
    if (!rolesPresent.has(role)) {
      return { role, Morning: 0, Evening: 0, Night: 0 };
    }
    return {
      role,
      Morning: def.Morning,
      Evening: def.Evening,
      Night: def.Night,
    };
  });
}

function getCellSelectStyles(cell: AutoScheduleDraftCell): string {
  if (cell.lockedExistingShiftId) {
    return 'border-slate-300 bg-slate-100 text-slate-700';
  }
  if (cell.assignedShift === 'Morning') {
    return 'border-sky-300 bg-sky-50 text-sky-900 font-semibold';
  }
  if (cell.assignedShift === 'Evening') {
    return 'border-amber-300 bg-amber-50 text-amber-900 font-semibold';
  }
  if (cell.assignedShift === 'Night') {
    return 'border-indigo-300 bg-indigo-50 text-indigo-900 font-semibold';
  }
  return 'border-slate-200 bg-white text-slate-500';
}

export function AutoSchedulePage() {
  const { currentUser, settings, dataVersion, addToast, refreshAll } = useApp();
  const [departments, setDepartments] = useState<Department[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);

  const today = getTodayIST();
  const isDeptHead = currentUser?.role === 'Department Head';

  const [departmentId, setDepartmentId] = useState('');
  const [startDate, setStartDate] = useState(today);
  const [days, setDays] = useState<7 | 14>(7);
  const [enabledShiftTypes, setEnabledShiftTypes] = useState<RosterShiftType[]>([
    'Morning',
    'Evening',
    'Night',
  ]);
  const [minimums, setMinimums] = useState<AutoScheduleRoleMinimum[]>(
    DEFAULT_AUTO_SCHEDULE_DEFAULTS.map((d) => ({ ...d }))
  );
  const [replaceExisting, setReplaceExisting] = useState(false);

  const [draft, setDraft] = useState<AutoScheduleDraft | null>(null);
  const [generating, setGenerating] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [generateError, setGenerateError] = useState<string | null>(null);

  const [publishConfirmOpen, setPublishConfirmOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [lastPublishedSummary, setLastPublishedSummary] = useState<{
    departmentName: string;
    startDate: string;
    days: number;
    createdCount: number;
    uncoveredCount: number;
    replacedCount: number;
  } | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [depts, emps] = await Promise.all([
          employeeService.listDepartments(),
          employeeService.list(),
        ]);
        if (!active) return;
        const clinicalDepts = depts.filter(
          (d) => d.category !== 'Corporate & Support'
        );
        setDepartments(clinicalDepts.length > 0 ? clinicalDepts : depts);
        setEmployees(emps);

        if (!departmentId) {
          const initialDept =
            currentUser?.role === 'Department Head'
              ? currentUser.departmentId
              : clinicalDepts[0]?.id ?? depts[0]?.id ?? '';
          setDepartmentId(initialDept);
          if (initialDept) {
            setMinimums(
              buildDepartmentMinimums(
                initialDept,
                emps,
                settings?.autoScheduleDefaults ?? DEFAULT_AUTO_SCHEDULE_DEFAULTS
              )
            );
          }
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [currentUser, dataVersion, departmentId, settings]);

  const handleDepartmentChange = (nextDeptId: string) => {
    setDepartmentId(nextDeptId);
    setDraft(null);
    setEditError(null);
    setGenerateError(null);
    setMinimums(
      buildDepartmentMinimums(
        nextDeptId,
        employees,
        settings?.autoScheduleDefaults ?? DEFAULT_AUTO_SCHEDULE_DEFAULTS
      )
    );
  };

  const handleResetDefaults = () => {
    if (!departmentId) return;
    setMinimums(
      buildDepartmentMinimums(
        departmentId,
        employees,
        settings?.autoScheduleDefaults ?? DEFAULT_AUTO_SCHEDULE_DEFAULTS
      )
    );
  };

  const toggleShiftType = (st: RosterShiftType) => {
    setEnabledShiftTypes((prev) =>
      prev.includes(st) ? prev.filter((item) => item !== st) : [...prev, st]
    );
  };

  const handleGenerateDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    setGenerateError(null);
    setEditError(null);
    setLastPublishedSummary(null);
    setGenerating(true);
    try {
      const nextDraft = await autoScheduleService.generateDraft({
        departmentId,
        startDate,
        days,
        enabledShiftTypes,
        minimums,
        replaceExisting,
      });
      setDraft(nextDraft);
    } catch (err) {
      setGenerateError(
        err instanceof Error ? err.message : 'Unable to generate draft schedule.'
      );
    } finally {
      setGenerating(false);
    }
  };

  const handleCellChange = async (
    employeeId: string,
    date: string,
    newShift: RosterShiftType | 'Off'
  ) => {
    if (!draft) return;
    setEditError(null);
    try {
      const updated = await autoScheduleService.editDraftCell({
        draft,
        employeeId,
        date,
        newShift,
      });
      setDraft(updated);
    } catch (err) {
      setEditError(
        err instanceof Error
          ? err.message
          : 'This manual shift change violates scheduling rules.'
      );
    }
  };

  const handleDiscardDraft = () => {
    setDraft(null);
    setEditError(null);
    addToast({
      type: 'info',
      title: 'Draft discarded',
      description: 'No existing shifts or schedules were changed.',
    });
  };

  const handleConfirmPublish = async () => {
    if (!draft) return;
    setPublishing(true);
    try {
      const res = await autoScheduleService.publishDraft({
        draft,
        replaceConfirmed: true,
      });
      setPublishConfirmOpen(false);
      setLastPublishedSummary({
        departmentName: draft.departmentName,
        startDate: draft.startDate,
        days: draft.days,
        createdCount: res.createdCount,
        uncoveredCount: res.uncoveredCount,
        replacedCount: res.replacedCount,
      });
      setDraft(null);
      setEditError(null);
      await refreshAll();
      addToast({
        type: 'success',
        title: 'Schedule published',
        description: `${res.createdCount} assigned shift(s) saved and staff notified.`,
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Publish failed',
        description: err instanceof Error ? err.message : 'Unable to publish draft.',
      });
    } finally {
      setPublishing(false);
    }
  };

  // Group draft cells into rows ordered by Role group then Employee ID (the circle)
  const draftRows = useMemo(() => {
    if (!draft) return [];
    const empRowMap = new Map<
      string,
      {
        employeeId: string;
        employeeCode: string;
        employeeName: string;
        employeeRole: string;
        roleGroup: AutoScheduleRole;
        cellsByDate: Map<string, AutoScheduleDraftCell>;
      }
    >();

    for (const cell of draft.cells) {
      let row = empRowMap.get(cell.employeeId);
      if (!row) {
        row = {
          employeeId: cell.employeeId,
          employeeCode: cell.employeeCode,
          employeeName: cell.employeeName,
          employeeRole: cell.employeeRole,
          roleGroup: cell.roleGroup,
          cellsByDate: new Map(),
        };
        empRowMap.set(cell.employeeId, row);
      }
      row.cellsByDate.set(cell.date, cell);
    }

    const roleOrder = new Map(AUTO_SCHEDULE_ROLES.map((r, i) => [r, i]));
    return [...empRowMap.values()].sort((a, b) => {
      const rDiff =
        (roleOrder.get(a.roleGroup) ?? 9) - (roleOrder.get(b.roleGroup) ?? 9);
      if (rDiff !== 0) return rDiff;
      return a.employeeCode.localeCompare(b.employeeCode, 'en', {
        numeric: true,
      });
    });
  }, [draft]);

  const draftStats = useMemo(() => {
    if (!draft) return { assigned: 0, kept: 0, covers: 0 };
    let assigned = 0;
    let kept = 0;
    let covers = 0;
    for (const c of draft.cells) {
      if (c.lockedExistingShiftId) {
        kept += 1;
      } else if (c.assignedShift !== 'Off') {
        assigned += 1;
        if (c.isCoverAssignment) covers += 1;
      }
    }
    return { assigned, kept, covers };
  }, [draft]);

  const deptStaffCounts = useMemo(() => {
    const counts: Record<AutoScheduleRole, number> = {
      Doctor: 0,
      Nurse: 0,
      'Allied Medical Staff': 0,
    };
    for (const e of employees) {
      if (
        e.departmentId === departmentId &&
        e.employmentStatus === 'Active' &&
        e.accountStatus === 'Active'
      ) {
        const rg = mapEmployeeToAutoScheduleRole(e);
        if (rg) counts[rg] += 1;
      }
    }
    return counts;
  }, [employees, departmentId]);

  if (loading) {
    return (
      <div className="p-8 text-center text-sm text-slate-500">
        Loading department roster data…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <Link
            to="/shifts"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Shift Schedule</span>
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h1 className="text-xl font-bold text-slate-900">
              Auto-Schedule (Draft)
            </h1>
            <StatusBadge label="Draft" />
          </div>
          <p className="mt-0.5 text-sm text-slate-600">
            Rules-based round-robin circle roster (Morning → Morning → Evening →
            Evening → Night → Off → Off). Nothing is saved until you review and
            publish.
          </p>
        </div>
      </div>

      {/* Published Confirmation Banner */}
      {lastPublishedSummary && (
        <div
          role="status"
          className="flex flex-col justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 sm:flex-row sm:items-center"
        >
          <div className="flex items-start gap-3">
            <CheckCircle2
              className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700"
              aria-hidden="true"
            />
            <div className="text-xs text-emerald-900">
              <p className="text-sm font-semibold">
                Schedule published for {lastPublishedSummary.departmentName}
              </p>
              <p className="mt-0.5">
                Created{' '}
                <span className="font-semibold tabular-nums">
                  {lastPublishedSummary.createdCount}
                </span>{' '}
                assigned shift(s) and{' '}
                <span className="font-semibold tabular-nums">
                  {lastPublishedSummary.uncoveredCount}
                </span>{' '}
                uncovered slot(s) for {lastPublishedSummary.days} days from{' '}
                {formatISTDate(lastPublishedSummary.startDate)}
                {lastPublishedSummary.replacedCount > 0
                  ? ` (${lastPublishedSummary.replacedCount} prior shift(s) replaced)`
                  : ''}
                . Notifications and audit log updated.
              </p>
            </div>
          </div>
          <Link
            to="/shifts"
            className="inline-flex items-center justify-center rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
          >
            View Shift Schedule
          </Link>
        </div>
      )}

      {/* Configuration Form */}
      <form
        onSubmit={handleGenerateDraft}
        className="space-y-5 rounded-xl border border-slate-200 bg-white p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900">
            <CalendarClock className="h-4 w-4 text-teal-700" aria-hidden="true" />
            <span>Roster Inputs &amp; Coverage Rules</span>
          </h2>
          <button
            type="button"
            onClick={handleResetDefaults}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset minimums to Settings defaults</span>
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label
              htmlFor="auto-dept"
              className="block text-xs font-medium text-slate-700"
            >
              Department
            </label>
            <select
              id="auto-dept"
              disabled={isDeptHead}
              value={departmentId}
              onChange={(e) => handleDepartmentChange(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-50"
            >
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="auto-start-date"
              className="block text-xs font-medium text-slate-700"
            >
              Start Date (Asia/Kolkata)
            </label>
            <input
              id="auto-start-date"
              type="date"
              required
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-sm tabular-nums"
            />
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700">
              Number of Days
            </span>
            <div className="mt-1 grid grid-cols-2 gap-2">
              {([7, 14] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setDays(n)}
                  aria-pressed={days === n}
                  className={`h-10 rounded-lg border text-sm font-semibold transition-colors ${
                    days === n
                      ? 'border-teal-700 bg-teal-50 text-teal-900'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {n} days
                </button>
              ))}
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700">
              Shift Types Included
            </span>
            <div className="mt-1.5 space-y-1">
              {ROSTER_SHIFT_TYPES.map((st) => (
                <label
                  key={st}
                  className="flex items-center gap-2 text-xs text-slate-800"
                >
                  <input
                    type="checkbox"
                    checked={enabledShiftTypes.includes(st)}
                    onChange={() => toggleShiftType(st)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-700"
                  />
                  <span>
                    {st}{' '}
                    <span className="text-slate-500 tabular-nums">
                      {st === 'Morning'
                        ? '(07:00–15:00)'
                        : st === 'Evening'
                        ? '(15:00–23:00)'
                        : '(23:00–07:00)'}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* Minimum Staff Needed Per Shift & Role */}
        <div>
          <p className="mb-2 text-xs font-medium text-slate-700">
            Minimum staff needed per shift and role (active circle staff shown per
            role)
          </p>
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                <tr>
                  <th className="px-3 py-2">Role</th>
                  <th className="px-3 py-2">Active in Dept</th>
                  <th className="px-3 py-2">Morning (07:00–15:00)</th>
                  <th className="px-3 py-2">Evening (15:00–23:00)</th>
                  <th className="px-3 py-2">Night (23:00–07:00)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {minimums.map((row, idx) => (
                  <tr key={row.role}>
                    <td className="px-3 py-2 font-semibold text-slate-800">
                      {row.role}
                    </td>
                    <td className="px-3 py-2 text-slate-600 tabular-nums">
                      {deptStaffCounts[row.role]} staff
                    </td>
                    {ROSTER_SHIFT_TYPES.map((win) => (
                      <td key={win} className="px-3 py-1.5">
                        <input
                          type="number"
                          min={0}
                          max={20}
                          disabled={!enabledShiftTypes.includes(win)}
                          aria-label={`Minimum ${row.role} for ${win} shift`}
                          value={row[win]}
                          onChange={(e) => {
                            const val = Math.max(0, Number(e.target.value) || 0);
                            setMinimums((prev) =>
                              prev.map((m, i) =>
                                i === idx ? { ...m, [win]: val } : m
                              )
                            );
                          }}
                          className="h-8 w-20 rounded-md border border-slate-300 px-2 text-xs tabular-nums disabled:bg-slate-100 disabled:text-slate-400"
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex flex-col justify-between gap-4 border-t border-slate-100 pt-4 sm:flex-row sm:items-center">
          <label className="flex items-start gap-2.5 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={replaceExisting}
              onChange={(e) => setReplaceExisting(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700"
            />
            <span>
              <span className="font-semibold text-slate-900">
                Replace existing shifts
              </span>{' '}
              — off by default. Existing published shifts are preserved unless you
              check this and confirm before publishing.
            </span>
          </label>

          <button
            type="submit"
            disabled={generating || enabledShiftTypes.length === 0 || !departmentId}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-teal-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
          >
            <CalendarClock className="h-4 w-4" aria-hidden="true" />
            <span>{generating ? 'Generating Draft…' : 'Generate Draft'}</span>
          </button>
        </div>

        {generateError && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
          >
            {generateError}
          </div>
        )}
      </form>

      {/* Draft Workspace */}
      {draft && (
        <div className="space-y-6">
          {/* Draft Status & Action Bar */}
          <div className="flex flex-col justify-between gap-4 rounded-xl border border-amber-300 bg-amber-50 p-4 lg:flex-row lg:items-center">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge label="Draft" />
                <h2 className="text-base font-bold text-slate-900">
                  {draft.departmentName} — {draft.days}-day proposed roster (
                  {formatISTDate(draft.startDate)} to{' '}
                  {formatISTDate(draft.dates[draft.dates.length - 1])})
                </h2>
              </div>
              <p className="mt-1 text-xs text-slate-700 tabular-nums">
                {draftStats.assigned} proposed shift(s) · {draftStats.kept} kept
                published shift(s) · {draftStats.covers} cover assignment(s) ·{' '}
                {draft.unfilledSlots.length} unfilled slot(s)
                {draft.replaceExisting && draft.replacedShiftIds.length > 0
                  ? ` · ${draft.replacedShiftIds.length} existing shift(s) queued for replacement`
                  : ''}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleDiscardDraft}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Discard draft</span>
              </button>
              <button
                type="button"
                onClick={() => setPublishConfirmOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-800"
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                <span>Publish schedule</span>
              </button>
            </div>
          </div>

          {editError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div>
                <p className="font-semibold">Cell edit blocked by scheduling rules</p>
                <p className="mt-0.5">{editError}</p>
              </div>
            </div>
          )}

          {/* Proposed Shifts Matrix (Editable Cells) */}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Proposed Roster Calendar (Click any cell to edit)
                </h3>
                <p className="text-xs text-slate-500">
                  Rest ({settings?.minRestHours ?? 11}h), weekly hours (
                  {settings?.maxWeeklyHours ?? 48}h), approved leave, and
                  existing overlaps are checked live on every edit.
                </p>
              </div>
            </div>

            {draftRows.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                No active clinical or allied staff found in {draft.departmentName}.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="sticky left-0 z-10 min-w-[180px] border-r border-slate-200 bg-slate-50 px-3 py-2.5 font-semibold">
                        Staff Member (Circle)
                      </th>
                      {draft.dates.map((d) => {
                        const h = formatShortHeaderDate(d);
                        return (
                          <th
                            key={d}
                            className={`min-w-[118px] px-2 py-2 text-center font-semibold ${
                              h.weekend ? 'bg-slate-100/80 text-slate-800' : ''
                            }`}
                          >
                            <div>{h.dayName}</div>
                            <div className="font-normal text-slate-500 tabular-nums">
                              {h.shortDate}
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {draftRows.map((row) => (
                      <tr key={row.employeeId} className="hover:bg-slate-50/60">
                        <td className="sticky left-0 z-10 border-r border-slate-200 bg-white px-3 py-2.5">
                          <p className="font-semibold text-slate-900">
                            {row.employeeName}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {row.employeeCode} · {row.roleGroup}
                          </p>
                        </td>
                        {draft.dates.map((d) => {
                          const cell = row.cellsByDate.get(d);
                          if (!cell) {
                            return (
                              <td key={d} className="px-2 py-2 text-center text-slate-400">
                                —
                              </td>
                            );
                          }
                          return (
                            <td
                              key={d}
                              className={`px-1.5 py-2 align-top ${
                                isWeekendIST(d) ? 'bg-slate-50/50' : ''
                              }`}
                            >
                              <select
                                aria-label={`${row.employeeName} (${row.employeeCode}) shift on ${d}`}
                                disabled={Boolean(cell.lockedExistingShiftId)}
                                value={cell.assignedShift}
                                onChange={(e) =>
                                  void handleCellChange(
                                    row.employeeId,
                                    d,
                                    e.target.value as RosterShiftType | 'Off'
                                  )
                                }
                                title={cell.note}
                                className={`h-8 w-full rounded-md border px-2 text-xs ${getCellSelectStyles(
                                  cell
                                )}`}
                              >
                                <option value="Off">Off</option>
                                {draft.enabledShiftTypes.map((st) => (
                                  <option key={st} value={st}>
                                    {st}
                                  </option>
                                ))}
                              </select>
                              <div className="mt-1 flex items-center justify-between gap-1 text-[10px]">
                                {cell.lockedExistingShiftId ? (
                                  <span className="truncate text-slate-500">
                                    Published
                                  </span>
                                ) : cell.isCoverAssignment ? (
                                  <span className="truncate font-semibold text-teal-700">
                                    {cell.note}
                                  </span>
                                ) : cell.isManualEdit ? (
                                  <span className="truncate font-semibold text-sky-700">
                                    Edited
                                  </span>
                                ) : cell.note.startsWith('Off (') ? (
                                  <span className="truncate text-rose-700" title={cell.note}>
                                    {cell.note}
                                  </span>
                                ) : (
                                  <span className="truncate text-slate-400">
                                    {cell.patternShift === 'Off'
                                      ? 'Pattern Off'
                                      : 'Pattern'}
                                  </span>
                                )}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Unfilled Slots & Cover Assignment Reasons */}
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Unfilled Slots */}
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  Unfilled Slots ({draft.unfilledSlots.length})
                </h3>
                {draft.unfilledSlots.length > 0 && (
                  <StatusBadge label="Unfilled" />
                )}
              </div>
              {draft.unfilledSlots.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500">
                  All minimum staffing slots are covered for this draft window.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-100">
                  {draft.unfilledSlots.map((slot) => (
                    <li key={slot.id} className="py-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 tabular-nums">
                          {formatISTDate(slot.date)} · {slot.shiftType} (
                          {slot.roleGroup})
                        </span>
                        <StatusBadge label="Unfilled" />
                      </div>
                      <p className="mt-1 font-medium text-rose-800">
                        {slot.reason}
                      </p>
                      {slot.failedChecks.length > 0 && (
                        <details className="mt-1 text-[11px] text-slate-600">
                          <summary className="cursor-pointer font-medium text-slate-500 hover:text-slate-800">
                            View circle eligibility checks ({slot.failedChecks.length})
                          </summary>
                          <ul className="mt-1 list-disc space-y-0.5 pl-4">
                            {slot.failedChecks.map((line, i) => (
                              <li key={i}>{line}</li>
                            ))}
                          </ul>
                        </details>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Plain-language Cover Reasons */}
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  Cover Assignment Reasons ({draft.coverReasons.length})
                </h3>
                {draft.coverReasons.length > 0 && <StatusBadge label="Cover" />}
              </div>
              {draft.coverReasons.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500">
                  No cover assignments were needed beyond the base round-robin
                  pattern.
                </p>
              ) : (
                <ul className="mt-3 max-h-96 divide-y divide-slate-100 overflow-y-auto pr-1">
                  {draft.coverReasons.map((cr) => (
                    <li key={cr.id} className="py-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 tabular-nums">
                          {formatISTDate(cr.date)} · {cr.shiftType} ({cr.roleGroup})
                        </span>
                        <span className="font-mono text-[11px] font-semibold text-teal-700">
                          {cr.coverEmployeeCode}
                        </span>
                      </div>
                      <p className="mt-1 text-slate-700">{cr.reason}</p>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Fairness Summary Per Person */}
          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
              <Users className="h-4 w-4 text-teal-700" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-slate-900">
                Fairness Summary Per Person
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5">Staff Member</th>
                    <th className="px-4 py-2.5">Role</th>
                    <th className="px-4 py-2.5 text-right">Total Shifts</th>
                    <th className="px-4 py-2.5 text-right">Nights</th>
                    <th className="px-4 py-2.5 text-right">Weekends</th>
                    <th className="px-4 py-2.5 text-right">Hours</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {draft.fairnessSummary.map((row) => (
                    <tr key={row.employeeId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5">
                        <span className="font-semibold text-slate-900">
                          {row.employeeName}
                        </span>{' '}
                        <span className="font-mono text-slate-500">
                          ({row.employeeCode})
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-700">
                        {row.roleGroup}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-slate-900 tabular-nums">
                        {row.totalShifts}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-800 tabular-nums">
                        {row.nightShifts}
                      </td>
                      <td className="px-4 py-2.5 text-right text-slate-800 tabular-nums">
                        {row.weekendShifts}
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold text-teal-800 tabular-nums">
                        {row.totalHours}h
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      <ConfirmDialog
        open={publishConfirmOpen && draft !== null}
        title="Publish Auto-Schedule?"
        description={
          draft
            ? `Publish ${draftStats.assigned} assigned shift(s)${
                draft.unfilledSlots.length > 0
                  ? ` and ${draft.unfilledSlots.length} unfilled slot(s)`
                  : ''
              } for ${draft.departmentName} (${formatISTDate(
                draft.startDate
              )} – ${formatISTDate(
                draft.dates[draft.dates.length - 1]
              )})? This creates shifts, sends "new shift" notifications, updates dashboards, and records one audit log entry.`
            : ''
        }
        confirmLabel="Confirm & Publish"
        tone={draft?.replaceExisting ? 'danger' : 'primary'}
        busy={publishing}
        onConfirm={() => void handleConfirmPublish()}
        onCancel={() => setPublishConfirmOpen(false)}
      >
        {draft?.replaceExisting && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-900">
            &ldquo;Replace existing shifts&rdquo; is enabled:{' '}
            <span className="font-bold tabular-nums">
              {draft.replacedShiftIds.length}
            </span>{' '}
            existing published shift(s) in this date window will be replaced.
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
