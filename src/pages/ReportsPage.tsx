import { useEffect, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { reportService } from '../services';
import { formatISTDate, formatISTTime, getTodayIST } from '../utils/time';

type ReportType =
  | 'daily_attendance'
  | 'department_staffing'
  | 'employee_shifts'
  | 'leave'
  | 'workload'
  | 'emergency';

type ReportSnapshot = Awaited<ReturnType<typeof reportService.getReportSnapshot>>;

function escapeCsv(val: unknown): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function ReportsPage() {
  const { dataVersion, addToast } = useApp();
  const [snapshot, setSnapshot] = useState<ReportSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [reportType, setReportType] = useState<ReportType>('daily_attendance');
  const [deptFilter, setDeptFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const snap = await reportService.getReportSnapshot();
        if (active) setSnapshot(snap);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [dataVersion]);

  const { headers, rows } = useMemo(() => {
    if (!snapshot) return { headers: [] as string[], rows: [] as string[][] };
    const deptMap = new Map(snapshot.departments.map((d) => [d.id, d.name]));
    const empMap = new Map(snapshot.employees.map((e) => [e.id, e]));
    const today = getTodayIST();

    switch (reportType) {
      case 'daily_attendance': {
        const list = snapshot.attendanceRecords.filter((r) => {
          if (deptFilter && r.departmentId !== deptFilter) return false;
          if (dateFilter && r.date !== dateFilter) return false;
          return true;
        });
        return {
          headers: [
            'Date',
            'Employee ID',
            'Employee Name',
            'Department',
            'Action',
            'Timestamp',
            'QR Status',
            'GPS Status',
            'GPS Source',
            'Final Status',
          ],
          rows: list.map((r) => {
            const emp = empMap.get(r.employeeId);
            return [
              r.date,
              emp?.employeeId ?? r.employeeId,
              emp?.fullName ?? 'Unknown',
              deptMap.get(r.departmentId) ?? '',
              r.action,
              formatISTTime(r.timestamp),
              r.qrPassed ? 'Passed' : 'Failed',
              r.gpsPassed ? 'Passed' : 'Failed',
              r.gpsSource,
              r.status,
            ];
          }),
        };
      }

      case 'department_staffing': {
        const targetDate = dateFilter || today;
        const list = snapshot.departments.filter(
          (d) => !deptFilter || d.id === deptFilter
        );
        return {
          headers: [
            'Code',
            'Department',
            'Category',
            'Active Staff',
            `Scheduled Shifts (${targetDate})`,
            `Uncovered Shifts (${targetDate})`,
            `Present (${targetDate})`,
          ],
          rows: list.map((d) => {
            const activeStaff = snapshot.employees.filter(
              (e) =>
                e.departmentId === d.id && e.employmentStatus === 'Active'
            ).length;
            const shiftsDay = snapshot.shifts.filter(
              (s) =>
                s.departmentId === d.id &&
                s.date === targetDate &&
                s.status !== 'Cancelled'
            );
            const uncovered = shiftsDay.filter(
              (s) => s.status === 'Uncovered'
            ).length;
            const present = new Set(
              snapshot.attendanceRecords
                .filter(
                  (r) =>
                    r.departmentId === d.id &&
                    r.date === targetDate &&
                    (r.status === 'Verified' ||
                      r.status === 'Approved by Exception')
                )
                .map((r) => r.employeeId)
            ).size;
            return [
              d.code,
              d.name,
              d.category,
              String(activeStaff),
              String(shiftsDay.length),
              String(uncovered),
              String(present),
            ];
          }),
        };
      }

      case 'employee_shifts': {
        const list = snapshot.shifts.filter((s) => {
          if (deptFilter && s.departmentId !== deptFilter) return false;
          if (dateFilter && s.date !== dateFilter) return false;
          return true;
        });
        return {
          headers: [
            'Date',
            'Department',
            'Shift Type',
            'Start (IST)',
            'End (IST)',
            'Required Role',
            'Assigned Employee',
            'Status',
          ],
          rows: list.map((s) => {
            const emp = s.assignedEmployeeId
              ? empMap.get(s.assignedEmployeeId)
              : null;
            return [
              s.date,
              deptMap.get(s.departmentId) ?? '',
              s.shiftType,
              formatISTTime(s.startTime),
              formatISTTime(s.endTime),
              s.requiredRole,
              emp ? `${emp.employeeId} ${emp.fullName}` : 'Uncovered',
              s.status,
            ];
          }),
        };
      }

      case 'leave': {
        const list = snapshot.leaveRequests.filter(
          (l) => !deptFilter || l.departmentId === deptFilter
        );
        return {
          headers: [
            'Employee',
            'Department',
            'Leave Type',
            'Urgent',
            'Start Date',
            'End Date',
            'Status',
            'Reason',
          ],
          rows: list.map((l) => {
            const emp = empMap.get(l.employeeId);
            return [
              emp ? `${emp.employeeId} ${emp.fullName}` : l.employeeId,
              deptMap.get(l.departmentId) ?? '',
              l.leaveType,
              l.urgent ? 'Yes' : 'No',
              l.startDate,
              l.endDate,
              l.status,
              l.reason,
            ];
          }),
        };
      }

      case 'workload': {
        const list = snapshot.workloadAssessments.filter((w) => {
          const emp = empMap.get(w.employeeId);
          if (!emp) return false;
          if (deptFilter && emp.departmentId !== deptFilter) return false;
          return true;
        });
        return {
          headers: [
            'Employee ID',
            'Name',
            'Department',
            'Role',
            'Exposure Score',
            'Category',
            'Planning Note',
          ],
          rows: list.map((w) => {
            const emp = empMap.get(w.employeeId)!;
            return [
              emp.employeeId,
              emp.fullName,
              deptMap.get(emp.departmentId) ?? '',
              emp.role,
              w.score !== null ? String(w.score) : 'Insufficient data',
              w.category,
              w.recommendationNote,
            ];
          }),
        };
      }

      case 'emergency': {
        const list = snapshot.emergencyRequests.filter((r) => {
          if (deptFilter && r.departmentId !== deptFilter) return false;
          if (dateFilter && r.date !== dateFilter) return false;
          return true;
        });
        return {
          headers: [
            'Date',
            'Department',
            'Required Role',
            'Specialty',
            'Reason',
            'Status',
            'Filled By',
          ],
          rows: list.map((r) => {
            const filler = r.filledByEmployeeId
              ? empMap.get(r.filledByEmployeeId)
              : null;
            return [
              r.date,
              deptMap.get(r.departmentId) ?? '',
              r.requiredRole,
              r.requiredSpecialty || 'Any',
              r.reason,
              r.status,
              filler ? `${filler.employeeId} ${filler.fullName}` : '—',
            ];
          }),
        };
      }
    }
  }, [snapshot, reportType, deptFilter, dateFilter]);

  const handleExportCsv = () => {
    const csvLines = [
      headers.map(escapeCsv).join(','),
      ...rows.map((r) => r.map(escapeCsv).join(',')),
    ].join('\n');
    const blob = new Blob([csvLines], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `caregrid-${reportType}-${formatISTDate(getTodayIST()).replace(
      /\s+/g,
      '-'
    )}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    addToast({
      type: 'success',
      title: 'CSV exported',
      description: `${rows.length} row(s) downloaded.`,
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Reports &amp; CSV Export
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Live operational reports generated from stored CareGrid records.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          disabled={rows.length === 0}
          className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
        >
          <Download className="h-4 w-4" aria-hidden="true" />
          <span>Export CSV</span>
        </button>
      </div>

      {/* Report Selector & Filters */}
      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-3">
        <div>
          <label
            htmlFor="rep-type"
            className="block text-xs font-medium text-slate-600"
          >
            Report Type
          </label>
          <select
            id="rep-type"
            value={reportType}
            onChange={(e) => setReportType(e.target.value as ReportType)}
            className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium"
          >
            <option value="daily_attendance">Daily Attendance</option>
            <option value="department_staffing">Department Staffing</option>
            <option value="employee_shifts">Employee Shifts</option>
            <option value="leave">Leave &amp; Sick Requests</option>
            <option value="workload">Workload Exposure</option>
            <option value="emergency">Emergency Requests</option>
          </select>
        </div>

        <div>
          <label
            htmlFor="rep-dept"
            className="block text-xs font-medium text-slate-600"
          >
            Department Filter
          </label>
          <select
            id="rep-dept"
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
          >
            <option value="">All departments</option>
            {snapshot?.departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="rep-date"
            className="block text-xs font-medium text-slate-600"
          >
            Date Filter (optional)
          </label>
          <input
            id="rep-date"
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="mt-1 h-10 w-full rounded-lg border border-slate-300 px-3 text-xs tabular-nums"
          />
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Loading report data…
          </div>
        ) : rows.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No rows match the selected filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-600">
                <tr>
                  {headers.map((h) => (
                    <th key={h} className="px-4 py-3 whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.slice(0, 100).map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-slate-50/70">
                    {row.map((cell, cIdx) => (
                      <td
                        key={cIdx}
                        className="px-4 py-2.5 text-slate-700 tabular-nums"
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
