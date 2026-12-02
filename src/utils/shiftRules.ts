import type {
  Employee,
  LeaveRequest,
  Role,
  Shift,
  SystemSettings,
} from '../types/caregrid';
import {
  getDurationHours,
  getISTDateString,
  getWeekStartMondayIST,
  addDaysIST,
  rangesOverlap,
} from './time';

export interface ShiftValidationResult {
  valid: boolean;
  reasons: string[];
}

export function isRoleEligibleForShift(
  employeeRole: Role,
  requiredRole: Role
): boolean {
  if (employeeRole === requiredRole) return true;
  // Duty Manager is a clinical Nurse leader; Department Head (Emergency) is a Doctor
  if (requiredRole === 'Doctor' && employeeRole === 'Department Head') return true;
  if (requiredRole === 'Nurse' && employeeRole === 'Duty Manager') return true;
  return false;
}

export function calculateWeeklyHours(
  employeeId: string,
  targetDate: string,
  shifts: Shift[],
  excludeShiftId?: string
): number {
  const weekStart = getWeekStartMondayIST(targetDate);
  const weekEnd = addDaysIST(weekStart, 6);
  let total = 0;

  for (const s of shifts) {
    if (s.id === excludeShiftId) continue;
    if (s.status === 'Cancelled') continue;
    if (s.assignedEmployeeId !== employeeId) continue;
    if (s.date >= weekStart && s.date <= weekEnd) {
      total += getDurationHours(s.startTime, s.endTime);
    }
  }
  return Math.round(total * 10) / 10;
}

export function getMinRestGapHours(
  employeeId: string,
  candidateStartIso: string,
  candidateEndIso: string,
  shifts: Shift[],
  excludeShiftId?: string
): number | null {
  const cStart = new Date(candidateStartIso).getTime();
  const cEnd = new Date(candidateEndIso).getTime();
  let minGapHours: number | null = null;

  for (const s of shifts) {
    if (s.id === excludeShiftId) continue;
    if (s.status === 'Cancelled') continue;
    if (s.assignedEmployeeId !== employeeId) continue;
    const sStart = new Date(s.startTime).getTime();
    const sEnd = new Date(s.endTime).getTime();

    if (sEnd <= cStart) {
      const gap = (cStart - sEnd) / (1000 * 60 * 60);
      if (minGapHours === null || gap < minGapHours) minGapHours = gap;
    } else if (cEnd <= sStart) {
      const gap = (sStart - cEnd) / (1000 * 60 * 60);
      if (minGapHours === null || gap < minGapHours) minGapHours = gap;
    }
  }
  return minGapHours === null ? null : Math.round(minGapHours * 10) / 10;
}

export function validateShiftAssignment(params: {
  employee: Employee | null;
  departmentId: string;
  requiredRole: Role;
  date: string;
  startTime: string;
  endTime: string;
  shifts: Shift[];
  leaves: LeaveRequest[];
  settings: SystemSettings;
  excludeShiftId?: string;
}): ShiftValidationResult {
  const {
    employee,
    departmentId,
    requiredRole,
    date,
    startTime,
    endTime,
    shifts,
    leaves,
    settings,
    excludeShiftId,
  } = params;

  const reasons: string[] = [];

  if (new Date(endTime).getTime() <= new Date(startTime).getTime()) {
    reasons.push('Shift end time must be after start time.');
  }

  if (!employee) {
    return { valid: reasons.length === 0, reasons };
  }

  // 5. Employee active
  if (employee.employmentStatus !== 'Active' || employee.accountStatus !== 'Active') {
    reasons.push(
      `${employee.fullName} (${employee.employeeId}) is not active (Employment: ${employee.employmentStatus}, Account: ${employee.accountStatus}).`
    );
  }

  // 4. Role and department eligibility
  if (employee.departmentId !== departmentId) {
    reasons.push(
      `${employee.fullName} belongs to a different department and is not eligible for this department's regular shift.`
    );
  }
  if (!isRoleEligibleForShift(employee.role, requiredRole)) {
    reasons.push(
      `${employee.fullName}'s role (${employee.role}) does not match the required shift role (${requiredRole}).`
    );
  }

  // 3. Approved leave
  const endDate = getISTDateString(
    new Date(new Date(endTime).getTime() - 60000).toISOString()
  );
  const conflictingLeave = leaves.find(
    (l) =>
      l.employeeId === employee.id &&
      l.status === 'Approved' &&
      ((date >= l.startDate && date <= l.endDate) ||
        (endDate >= l.startDate && endDate <= l.endDate))
  );
  if (conflictingLeave) {
    reasons.push(
      `${employee.fullName} has approved ${conflictingLeave.leaveType.toLowerCase()} from ${conflictingLeave.startDate} to ${conflictingLeave.endDate}.`
    );
  }

  // 1. Overlapping shifts
  const overlapping = shifts.find(
    (s) =>
      s.id !== excludeShiftId &&
      s.status !== 'Cancelled' &&
      s.assignedEmployeeId === employee.id &&
      rangesOverlap(startTime, endTime, s.startTime, s.endTime)
  );
  if (overlapping) {
    reasons.push(
      `Overlapping shift detected on ${overlapping.date} (${overlapping.shiftType} shift).`
    );
  }

  // 2. Minimum rest between shifts (default 11h)
  const minGap = getMinRestGapHours(
    employee.id,
    startTime,
    endTime,
    shifts,
    excludeShiftId
  );
  if (minGap !== null && minGap < settings.minRestHours) {
    reasons.push(
      `Minimum rest rule violated: only ${minGap}h rest between shifts (minimum ${settings.minRestHours}h required).`
    );
  }

  // 6. Maximum weekly hours (default 48h)
  const existingHours = calculateWeeklyHours(
    employee.id,
    date,
    shifts,
    excludeShiftId
  );
  const newShiftHours = getDurationHours(startTime, endTime);
  const projectedHours = Math.round((existingHours + newShiftHours) * 10) / 10;
  if (projectedHours > settings.maxWeeklyHours) {
    reasons.push(
      `Maximum weekly hours exceeded: ${projectedHours}h would exceed the ${settings.maxWeeklyHours}h weekly limit.`
    );
  }

  return {
    valid: reasons.length === 0,
    reasons,
  };
}
