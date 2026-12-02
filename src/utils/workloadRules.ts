import type {
  Employee,
  Shift,
  SystemSettings,
  WorkloadAssessment,
  WorkloadCategory,
  WorkloadFactor,
} from '../types/caregrid';
import { addDaysIST, getDurationHours, getTodayIST } from './time';

export function isClinicalOrAllied(employee: Employee): boolean {
  return (
    employee.staffGroup === 'Doctors' ||
    employee.staffGroup === 'Nurses' ||
    employee.staffGroup === 'Allied Medical Staff'
  );
}

function getConsecutiveWorkingDays(
  employeeId: string,
  shifts: Shift[],
  referenceDate: string
): number {
  const workedDates = new Set(
    shifts
      .filter(
        (s) =>
          s.assignedEmployeeId === employeeId &&
          s.status !== 'Cancelled' &&
          s.date <= referenceDate
      )
      .map((s) => s.date)
  );

  let streak = 0;
  let cursor = referenceDate;
  // If no shift today, check streak ending yesterday so recent 6-day runs still register
  if (!workedDates.has(cursor)) {
    const yesterday = addDaysIST(cursor, -1);
    if (workedDates.has(yesterday)) {
      cursor = yesterday;
    } else {
      return 0;
    }
  }

  while (workedDates.has(cursor) && streak < 30) {
    streak += 1;
    cursor = addDaysIST(cursor, -1);
  }
  return streak;
}

function getWeeklyHoursForEmployee(
  employeeId: string,
  shifts: Shift[],
  startDate: string,
  endDate: string
): number {
  let hours = 0;
  for (const s of shifts) {
    if (
      s.assignedEmployeeId === employeeId &&
      s.status !== 'Cancelled' &&
      s.date >= startDate &&
      s.date <= endDate
    ) {
      hours += getDurationHours(s.startTime, s.endTime);
    }
  }
  return Math.round(hours * 10) / 10;
}

function hasOver12HoursInAny24hWindow(employeeShifts: Shift[]): boolean {
  if (employeeShifts.length === 0) return false;
  const sorted = [...employeeShifts].sort(
    (a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime()
  );

  for (let i = 0; i < sorted.length; i++) {
    const winStart = new Date(sorted[i].startTime).getTime();
    const winEnd = winStart + 24 * 60 * 60 * 1000;
    let totalMs = 0;

    for (const s of sorted) {
      const sStart = Math.max(winStart, new Date(s.startTime).getTime());
      const sEnd = Math.min(winEnd, new Date(s.endTime).getTime());
      if (sEnd > sStart) {
        totalMs += sEnd - sStart;
      }
    }
    if (totalMs / (1000 * 60 * 60) > 12) {
      return true;
    }
  }
  return false;
}

function countShortRestGaps(
  employeeShifts: Shift[],
  minRestHours: number
): number {
  if (employeeShifts.length < 2) return 0;
  const sorted = [...employeeShifts].sort(
    (a, b) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime()
  );
  let shortGaps = 0;
  for (let i = 1; i < sorted.length; i++) {
    const prevEnd = new Date(sorted[i - 1].endTime).getTime();
    const currStart = new Date(sorted[i].startTime).getTime();
    const gapHours = (currStart - prevEnd) / (1000 * 60 * 60);
    if (gapHours >= 0 && gapHours < minRestHours) {
      shortGaps += 1;
    }
  }
  return shortGaps;
}

export function calculateWorkloadAssessments(
  employees: Employee[],
  shifts: Shift[],
  settings: SystemSettings,
  referenceDate: string = getTodayIST()
): WorkloadAssessment[] {
  const window7Start = addDaysIST(referenceDate, -6);
  const window7End = referenceDate;
  const calculatedAt = new Date().toISOString();
  const weights = settings.workloadWeights;

  const clinicalEmployees = employees.filter(
    (e) => e.employmentStatus === 'Active' && isClinicalOrAllied(e)
  );

  // Precompute 7-day overtime per department to evaluate peer average
  const overtimeByEmployee = new Map<string, number>();
  const deptOvertimes = new Map<string, number[]>();

  for (const emp of clinicalEmployees) {
    const hrs = getWeeklyHoursForEmployee(
      emp.id,
      shifts,
      window7Start,
      window7End
    );
    const ot = Math.max(0, hrs - settings.maxWeeklyHours);
    overtimeByEmployee.set(emp.id, ot);
    const list = deptOvertimes.get(emp.departmentId) ?? [];
    list.push(ot);
    deptOvertimes.set(emp.departmentId, list);
  }

  const deptAvgOvertime = new Map<string, number>();
  for (const [deptId, list] of deptOvertimes.entries()) {
    const avg =
      list.length > 0 ? list.reduce((acc, v) => acc + v, 0) / list.length : 0;
    deptAvgOvertime.set(deptId, avg);
  }

  return clinicalEmployees.map((emp) => {
    const recentShifts = shifts.filter(
      (s) =>
        s.assignedEmployeeId === emp.id &&
        s.status !== 'Cancelled' &&
        s.date >= window7Start &&
        s.date <= window7End
    );

    const allPastOrTodayShifts = shifts.filter(
      (s) =>
        s.assignedEmployeeId === emp.id &&
        s.status !== 'Cancelled' &&
        s.date <= window7End
    );

    if (allPastOrTodayShifts.length === 0) {
      return {
        employeeId: emp.id,
        score: null,
        category: 'Insufficient data' as WorkloadCategory,
        factors: [],
        calculatedAt,
        recommendationNote:
          'Insufficient shift history to compute a workload exposure indicator.',
      };
    }

    const consecutiveDays = getConsecutiveWorkingDays(
      emp.id,
      shifts,
      referenceDate
    );
    const extraConsecutive = Math.max(
      0,
      consecutiveDays - weights.consecutiveDaysThreshold
    );
    const consecutivePoints =
      extraConsecutive * weights.pointsPerExtraConsecutiveDay;

    const nightShifts7d = recentShifts.filter(
      (s) => s.shiftType === 'Night'
    ).length;
    const nightPoints = nightShifts7d * weights.pointsPerNightShift7d;

    const over12hIn24h = hasOver12HoursInAny24hWindow(recentShifts);
    const over12hPoints = over12hIn24h ? weights.pointsFor24hOver12h : 0;

    const shortRestCount = countShortRestGaps(
      recentShifts,
      settings.minRestHours
    );
    const shortRestPoints = shortRestCount * weights.pointsPerShortRestGap;

    const weeklyHours = getWeeklyHoursForEmployee(
      emp.id,
      shifts,
      window7Start,
      window7End
    );
    const extraWeeklyHours = Math.max(
      0,
      Math.round((weeklyHours - settings.maxWeeklyHours) * 10) / 10
    );
    const weeklyHoursPoints = Math.round(
      extraWeeklyHours * weights.pointsPerWeeklyHourOverMax
    );

    const myOt = overtimeByEmployee.get(emp.id) ?? 0;
    const peerAvgOt = deptAvgOvertime.get(emp.departmentId) ?? 0;
    const abovePeerOt = myOt > peerAvgOt && myOt > 0;
    const peerOtPoints = abovePeerOt ? weights.pointsForOvertimeAbovePeerAvg : 0;

    const totalScore =
      consecutivePoints +
      nightPoints +
      over12hPoints +
      shortRestPoints +
      weeklyHoursPoints +
      peerOtPoints;

    let category: WorkloadCategory = 'Normal';
    if (totalScore >= 60) category = 'High';
    else if (totalScore >= 30) category = 'Watch';

    const factors: WorkloadFactor[] = [
      {
        key: 'consecutive_days',
        label: `Consecutive working days beyond ${weights.consecutiveDaysThreshold}`,
        observed: `${consecutiveDays} consecutive day(s) (${extraConsecutive} beyond ${weights.consecutiveDaysThreshold})`,
        points: consecutivePoints,
      },
      {
        key: 'night_shifts_7d',
        label: 'Night shifts in the last 7 days',
        observed: `${nightShifts7d} night shift(s)`,
        points: nightPoints,
      },
      {
        key: 'window_24h_over_12h',
        label: 'Any 24-hour window over 12 working hours',
        observed: over12hIn24h ? 'Yes (>12h in 24h)' : 'No',
        points: over12hPoints,
      },
      {
        key: 'short_rest_gaps',
        label: `Rest gaps shorter than ${settings.minRestHours} hours`,
        observed: `${shortRestCount} short rest gap(s)`,
        points: shortRestPoints,
      },
      {
        key: 'weekly_hours_over_max',
        label: `Weekly hours above ${settings.maxWeeklyHours}h`,
        observed: `${weeklyHours}h (${extraWeeklyHours}h above ${settings.maxWeeklyHours}h)`,
        points: weeklyHoursPoints,
      },
      {
        key: 'overtime_above_peer',
        label: 'Overtime above department peer average',
        observed: abovePeerOt
          ? `Yes (${myOt}h vs ${peerAvgOt.toFixed(1)}h avg)`
          : `No (${myOt}h vs ${peerAvgOt.toFixed(1)}h avg)`,
        points: peerOtPoints,
      },
    ];

    const recommendationNote =
      category === 'High'
        ? 'Recommend review: high recent shift intensity. Consider rest recovery or redistributing upcoming shifts.'
        : category === 'Watch'
        ? 'Recommend review: moderate workload exposure. Monitor upcoming night shifts and consecutive days.'
        : 'Within normal planning thresholds.';

    return {
      employeeId: emp.id,
      score: totalScore,
      category,
      factors,
      calculatedAt,
      recommendationNote,
    };
  });
}
