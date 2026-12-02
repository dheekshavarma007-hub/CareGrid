import { useEffect, useMemo, useState } from 'react';
import { Activity, ChevronDown, ChevronUp } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { employeeService, workloadService } from '../services';
import type {
  Department,
  Employee,
  WorkloadAssessment,
} from '../types/caregrid';
import { formatISTDate, formatISTTime } from '../utils/time';
import { StatusBadge } from '../components/StatusBadge';

export function WorkloadPage() {
  const { settings, dataVersion } = useApp();
  const [assessments, setAssessments] = useState<WorkloadAssessment[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<string>('');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [w, emps, depts] = await Promise.all([
          workloadService.listAssessments(),
          employeeService.list(),
          employeeService.listDepartments(),
        ]);
        if (!active) return;
        setAssessments(w);
        setEmployees(emps);
        setDepartments(depts);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [dataVersion]);

  const empMap = useMemo(
    () => new Map(employees.map((e) => [e.id, e])),
    [employees]
  );
  const deptMap = useMemo(
    () => new Map(departments.map((d) => [d.id, d.name])),
    [departments]
  );

  const sorted = useMemo(() => {
    return [...assessments]
      .filter((a) => !categoryFilter || a.category === categoryFilter)
      .sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  }, [assessments, categoryFilter]);

  const weights = settings?.workloadWeights;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Workload Exposure Score
          </h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Rule-based planning aid for Doctors, Nurses, and Allied Medical
            Staff. Scores support roster planning only — they are not medical
            judgements and must never be used for discipline.
          </p>
        </div>

        <div>
          <label htmlFor="wl-cat-filter" className="sr-only">
            Filter by category
          </label>
          <select
            id="wl-cat-filter"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium"
          >
            <option value="">All categories</option>
            <option value="High">High (&ge; 60)</option>
            <option value="Watch">Watch (30–59)</option>
            <option value="Normal">Normal (&lt; 30)</option>
            <option value="Insufficient data">Insufficient data</option>
          </select>
        </div>
      </div>

      {/* Open Formula Transparency Card */}
      {weights && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <Activity className="h-4 w-4 text-teal-700" aria-hidden="true" />
            <span>Active Workload Formula &amp; Weights (editable in Settings)</span>
          </h2>
          <div className="mt-2.5 grid gap-2 text-xs text-slate-600 sm:grid-cols-2 lg:grid-cols-3 tabular-nums">
            <div>
              +{weights.pointsPerExtraConsecutiveDay} per consecutive working day
              beyond {weights.consecutiveDaysThreshold}
            </div>
            <div>
              +{weights.pointsPerNightShift7d} per night shift in the last 7 days
            </div>
            <div>
              +{weights.pointsFor24hOver12h} if any 24-hour window &gt; 12h
            </div>
            <div>
              +{weights.pointsPerShortRestGap} per rest gap shorter than{' '}
              {settings?.minRestHours}h
            </div>
            <div>
              +{weights.pointsPerWeeklyHourOverMax} per weekly hour above{' '}
              {settings?.maxWeeklyHours}h
            </div>
            <div>
              +{weights.pointsForOvertimeAbovePeerAvg} if overtime exceeds
              department peer average
            </div>
          </div>
          <p className="mt-2 text-[11px] text-slate-500">
            Thresholds: Under 30 = Normal · 30 to 59 = Watch · 60 or more =
            High.
          </p>
        </div>
      )}

      {/* Workload Table */}
      <div className="space-y-3">
        {loading ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            Calculating workload exposure scores…
          </div>
        ) : sorted.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
            No staff match the selected category.
          </div>
        ) : (
          sorted.map((w) => {
            const emp = empMap.get(w.employeeId);
            if (!emp) return null;
            const expanded = expandedId === w.employeeId;
            return (
              <div
                key={w.employeeId}
                className="overflow-hidden rounded-xl border border-slate-200 bg-white"
              >
                <div className="flex flex-wrap items-center justify-between gap-4 p-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        {emp.fullName}
                      </span>
                      <span className="font-mono text-xs text-slate-500">
                        {emp.employeeId}
                      </span>
                      <StatusBadge label={w.category} />
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">
                      {deptMap.get(emp.departmentId)} · {emp.role} ·{' '}
                      {w.recommendationNote}
                    </p>
                  </div>

                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <p className="text-xs text-slate-500">Exposure Score</p>
                      <p className="text-xl font-bold text-slate-900 tabular-nums">
                        {w.score !== null ? w.score : 'Insufficient data'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedId(expanded ? null : w.employeeId)
                      }
                      aria-expanded={expanded}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <span>Factors</span>
                      {expanded ? (
                        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="border-t border-slate-100 bg-slate-50 px-4 py-3 text-xs">
                    <div className="mb-2 flex flex-wrap justify-between text-[11px] text-slate-500">
                      <span>
                        Calculated on {formatISTDate(w.calculatedAt)} at{' '}
                        {formatISTTime(w.calculatedAt)} IST
                      </span>
                      <span>
                        Managers decide schedule adjustments; nothing changes
                        automatically.
                      </span>
                    </div>
                    {w.factors.length === 0 ? (
                      <p className="text-slate-600">
                        Insufficient shift records to list factors.
                      </p>
                    ) : (
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {w.factors.map((f) => (
                          <div
                            key={f.key}
                            className="rounded-lg border border-slate-200 bg-white p-2.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-slate-800">
                                {f.label}
                              </span>
                              <span className="font-mono font-bold text-teal-800 tabular-nums">
                                +{f.points}
                              </span>
                            </div>
                            <p className="mt-1 text-slate-500">{f.observed}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
