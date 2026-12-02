import type {
  CandidateCheck,
  CoverageCandidate,
  Department,
  Employee,
  LeaveRequest,
  Role,
  Shift,
  SystemSettings,
  WorkloadAssessment,
} from '../types/caregrid';
import {
  calculateWeeklyHours,
  getMinRestGapHours,
  isRoleEligibleForShift,
} from './shiftRules';
import { getDurationHours, getISTDateString, rangesOverlap } from './time';

export function evaluateCoverageCandidates(params: {
  employees: Employee[];
  departments: Department[];
  shifts: Shift[];
  leaves: LeaveRequest[];
  workloads: WorkloadAssessment[];
  settings: SystemSettings;
  targetDepartmentId: string;
  requiredRole: Role;
  requiredSpecialty: string;
  date: string;
  startTime: string;
  endTime: string;
  hospitalName: string;
  excludeEmployeeId?: string;
}): CoverageCandidate[] {
  const {
    employees,
    departments,
    shifts,
    leaves,
    workloads,
    settings,
    targetDepartmentId,
    requiredRole,
    requiredSpecialty,
    date,
    startTime,
    endTime,
    hospitalName,
    excludeEmployeeId,
  } = params;

  const deptMap = new Map(departments.map((d) => [d.id, d.name]));
  const workloadMap = new Map(workloads.map((w) => [w.employeeId, w]));
  const shiftHours = getDurationHours(startTime, endTime);
  const endDate = getISTDateString(
    new Date(new Date(endTime).getTime() - 60000).toISOString()
  );

  // Evaluate employees matching the requested role OR in the same department/staff group
  // so scenarios like Zara Kulkarni (different dept Nurse) appear transparently in Ineligible list.
  const pool = employees.filter((emp) => {
    if (emp.id === excludeEmployeeId) return false;
    if (isRoleEligibleForShift(emp.role, requiredRole)) return true;
    if (emp.departmentId === targetDepartmentId) return true;
    return false;
  });

  const results: CoverageCandidate[] = pool.map((emp) => {
    const checks: CandidateCheck[] = [];
    const empDeptName = deptMap.get(emp.departmentId) ?? 'Unknown';
    const targetDeptName = deptMap.get(targetDepartmentId) ?? 'Target';

    // 1. Role check
    const rolePassed = isRoleEligibleForShift(emp.role, requiredRole);
    checks.push({
      label: 'Role',
      passed: rolePassed,
      detail: rolePassed
        ? `Matches ${requiredRole}`
        : `Role is ${emp.role} (needs ${requiredRole})`,
    });

    // 2. Specialty check
    const specTrim = requiredSpecialty.trim().toLowerCase();
    const specialtyPassed =
      !specTrim ||
      emp.specialty.toLowerCase().includes(specTrim) ||
      specTrim.includes(emp.specialty.toLowerCase());
    checks.push({
      label: 'Specialty',
      passed: specialtyPassed,
      detail: specialtyPassed
        ? emp.specialty || 'Matches requirement'
        : `Specialty is ${emp.specialty} (requested ${requiredSpecialty})`,
    });

    // 3. Department check
    const deptPassed = emp.departmentId === targetDepartmentId;
    checks.push({
      label: 'Department',
      passed: deptPassed,
      detail: deptPassed
        ? `Assigned to ${targetDeptName}`
        : `Assigned to ${empDeptName} (requested ${targetDeptName})`,
    });

    // 4. Same hospital
    const hospitalPassed = emp.hospitalName === hospitalName;
    checks.push({
      label: 'Same hospital',
      passed: hospitalPassed,
      detail: hospitalPassed
        ? emp.hospitalName
        : `Different hospital (${emp.hospitalName})`,
    });

    // 5. Active status
    const activePassed =
      emp.employmentStatus === 'Active' && emp.accountStatus === 'Active';
    checks.push({
      label: 'Active status',
      passed: activePassed,
      detail: activePassed
        ? 'Active employee'
        : `Status: ${emp.employmentStatus} / ${emp.accountStatus}`,
    });

    // 6 & 7. Available / no shift conflict
    const overlap = shifts.find(
      (s) =>
        s.status !== 'Cancelled' &&
        s.assignedEmployeeId === emp.id &&
        rangesOverlap(startTime, endTime, s.startTime, s.endTime)
    );
    const conflictPassed = !overlap;
    checks.push({
      label: 'Available (no shift conflict)',
      passed: conflictPassed,
      detail: conflictPassed
        ? 'No overlapping shift during window'
        : `Already assigned to ${overlap?.shiftType} shift on ${overlap?.date}`,
    });

    // 8. Not on approved leave
    const onLeave = leaves.find(
      (l) =>
        l.employeeId === emp.id &&
        l.status === 'Approved' &&
        ((date >= l.startDate && date <= l.endDate) ||
          (endDate >= l.startDate && endDate <= l.endDate))
    );
    const leavePassed = !onLeave;
    checks.push({
      label: 'Not on approved leave',
      passed: leavePassed,
      detail: leavePassed
        ? 'No approved leave on this date'
        : `On approved leave (${onLeave?.startDate} to ${onLeave?.endDate})`,
    });

    // 9. Minimum rest respected
    const minGap = getMinRestGapHours(emp.id, startTime, endTime, shifts);
    const restPassed = minGap === null || minGap >= settings.minRestHours;
    checks.push({
      label: `Minimum rest (${settings.minRestHours}h)`,
      passed: restPassed,
      detail:
        minGap === null
          ? 'Sufficient rest (no adjacent shifts)'
          : restPassed
          ? `${minGap}h rest gap available`
          : `Only ${minGap}h rest before/after adjacent shift (< ${settings.minRestHours}h)`,
    });

    // 10. Weekly hours not exceeded
    const existingHours = calculateWeeklyHours(emp.id, date, shifts);
    const projected = Math.round((existingHours + shiftHours) * 10) / 10;
    const hoursPassed = projected <= settings.maxWeeklyHours;
    checks.push({
      label: `Weekly hours (<= ${settings.maxWeeklyHours}h)`,
      passed: hoursPassed,
      detail: hoursPassed
        ? `${projected}h projected (${existingHours}h + ${shiftHours}h)`
        : `${projected}h would exceed ${settings.maxWeeklyHours}h limit`,
    });

    // 11. Workload exposure score (lower is better; High >= 60 is flagged)
    const workload = workloadMap.get(emp.id);
    const workloadScore = workload?.score ?? null;
    const workloadCategory = workload?.category ?? 'Insufficient data';
    const workloadPassed = workloadScore === null || workloadScore < 60;
    checks.push({
      label: 'Workload exposure',
      passed: workloadPassed,
      detail:
        workloadScore === null
          ? 'Insufficient data'
          : `${workloadScore} (${workloadCategory})`,
    });

    const eligible = checks.every((c) => c.passed);
    const failedNames = checks.filter((c) => !c.passed).map((c) => c.label);

    const reasonSummary = eligible
      ? `Eligible: ${empDeptName} ${emp.role}, available with ${
          minGap === null ? 'full rest' : `${minGap}h rest`
        }, ${existingHours}h this week, workload ${
          workloadScore === null ? 'N/A' : `${workloadScore} (${workloadCategory})`
        }.`
      : `Ineligible: failed ${failedNames.join(', ')}.`;

    return {
      employee: emp,
      departmentName: empDeptName,
      eligible,
      workloadScore,
      workloadCategory,
      weeklyHours: existingHours,
      checks,
      reasonSummary,
    };
  });

  // Sort: Eligible first, then lowest workload score, then lowest weekly hours, then name
  results.sort((a, b) => {
    if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
    const aScore = a.workloadScore ?? 999;
    const bScore = b.workloadScore ?? 999;
    if (aScore !== bScore) return aScore - bScore;
    if (a.weeklyHours !== b.weeklyHours) return a.weeklyHours - b.weeklyHours;
    return a.employee.fullName.localeCompare(b.employee.fullName);
  });

  return results;
}
