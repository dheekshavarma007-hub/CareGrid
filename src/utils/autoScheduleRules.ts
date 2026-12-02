import type {
  AutoScheduleCoverReason,
  AutoScheduleDraft,
  AutoScheduleDraftCell,
  AutoScheduleFairnessRow,
  AutoScheduleRole,
  AutoScheduleRoleMinimum,
  AutoScheduleUnfilledSlot,
  Department,
  Employee,
  LeaveRequest,
  Role,
  RosterShiftType,
  Shift,
  SystemSettings,
} from '../types/caregrid';
import { validateShiftAssignment } from './shiftRules';
import {
  addDaysIST,
  formatISTDate,
  getDayOfWeekIST,
  getDurationHours,
  getShiftBounds,
} from './time';

export const ROUND_ROBIN_PATTERN: readonly (RosterShiftType | 'Off')[] = [
  'Morning',
  'Morning',
  'Evening',
  'Evening',
  'Night',
  'Off',
  'Off',
];

export const AUTO_SCHEDULE_ROLES: readonly AutoScheduleRole[] = [
  'Doctor',
  'Nurse',
  'Allied Medical Staff',
];

export const ROSTER_SHIFT_TYPES: readonly RosterShiftType[] = [
  'Morning',
  'Evening',
  'Night',
];

export const DEFAULT_AUTO_SCHEDULE_DEFAULTS: AutoScheduleRoleMinimum[] = [
  { role: 'Doctor', Morning: 1, Evening: 1, Night: 1 },
  { role: 'Nurse', Morning: 1, Evening: 1, Night: 1 },
  { role: 'Allied Medical Staff', Morning: 1, Evening: 1, Night: 0 },
];

export function mapEmployeeToAutoScheduleRole(
  emp: Employee
): AutoScheduleRole | null {
  if (emp.role === 'Doctor' || emp.staffGroup === 'Doctors') {
    return 'Doctor';
  }
  if (emp.role === 'Nurse' || emp.staffGroup === 'Nurses') {
    return 'Nurse';
  }
  if (
    emp.role === 'Allied Medical Staff' ||
    emp.staffGroup === 'Allied Medical Staff'
  ) {
    return 'Allied Medical Staff';
  }
  return null;
}

export function mapRequiredRoleToAutoScheduleRole(
  role: Role
): AutoScheduleRole | null {
  if (role === 'Doctor' || role === 'Department Head') return 'Doctor';
  if (role === 'Nurse' || role === 'Duty Manager') return 'Nurse';
  if (role === 'Allied Medical Staff') return 'Allied Medical Staff';
  return null;
}

export function getRosterShiftBounds(
  date: string,
  shiftType: RosterShiftType
): { startTime: string; endTime: string } {
  switch (shiftType) {
    case 'Morning':
      return getShiftBounds(date, 7, 0, 15, 0);
    case 'Evening':
      return getShiftBounds(date, 15, 0, 23, 0);
    case 'Night':
      return getShiftBounds(date, 23, 0, 7, 0);
  }
}

export function isWeekendIST(date: string): boolean {
  const dow = getDayOfWeekIST(date);
  return dow === 0 || dow === 6;
}

function summarizeValidationReason(reasons: string[]): string {
  if (reasons.length === 0) return 'failed eligibility check';
  const joined = reasons.join(' ').toLowerCase();
  if (joined.includes('approved')) return 'on approved leave';
  if (joined.includes('minimum rest')) return 'fails minimum rest rule';
  if (joined.includes('weekly hours')) return 'exceeds max weekly hours';
  if (joined.includes('overlapping')) return 'overlaps with an existing shift';
  if (joined.includes('not active')) return 'staff account is inactive';
  return reasons[0].replace(/\.$/, '');
}

function buildUnfilledReason(
  roleGroup: AutoScheduleRole,
  circle: Employee[],
  date: string,
  shiftType: RosterShiftType,
  workingShifts: Shift[],
  leaves: LeaveRequest[],
  settings: SystemSettings,
  assignedOnDate: Set<string>,
  minRestHours: number
): { reason: string; failedChecks: string[] } {
  if (circle.length === 0) {
    return {
      reason: `No active ${roleGroup} in this department`,
      failedChecks: [`0 active ${roleGroup} assigned to department`],
    };
  }

  const bounds = getRosterShiftBounds(date, shiftType);
  const failedChecks: string[] = [];
  let restFailures = 0;
  let leaveFailures = 0;
  let hoursFailures = 0;
  let alreadyScheduled = 0;

  for (const emp of circle) {
    if (assignedOnDate.has(emp.id)) {
      alreadyScheduled += 1;
    }
    const res = validateShiftAssignment({
      employee: emp,
      departmentId: emp.departmentId,
      requiredRole: roleGroup,
      date,
      startTime: bounds.startTime,
      endTime: bounds.endTime,
      shifts: workingShifts,
      leaves,
      settings,
    });
    const combined = res.reasons.join(' ').toLowerCase();
    if (combined.includes('minimum rest')) restFailures += 1;
    if (combined.includes('approved')) leaveFailures += 1;
    if (combined.includes('weekly hours')) hoursFailures += 1;

    const short =
      res.reasons.length > 0
        ? res.reasons.map((r) => r.replace(/\.$/, '')).join('; ')
        : 'Already assigned on this date';
    failedChecks.push(`${emp.fullName} (${emp.employeeId}): ${short}`);
  }

  let reason = `No ${roleGroup} passes scheduling checks`;
  if (restFailures === circle.length) {
    reason = `No ${roleGroup} passes the rest rule (${minRestHours}h minimum)`;
  } else if (leaveFailures === circle.length) {
    reason = `All ${roleGroup} staff are on approved leave`;
  } else if (hoursFailures === circle.length) {
    reason = `All ${roleGroup} staff would exceed ${settings.maxWeeklyHours}h weekly limit`;
  } else if (restFailures > 0 && leaveFailures > 0) {
    reason = `No ${roleGroup} passes the rest rule or leave check (${leaveFailures} on leave, ${restFailures} short rest)`;
  } else if (restFailures > 0 && alreadyScheduled > 0) {
    reason = `No ${roleGroup} passes the rest rule or availability check`;
  } else if (hoursFailures > 0) {
    reason = `No ${roleGroup} passes weekly hours (${settings.maxWeeklyHours}h) and rest checks`;
  }

  return { reason, failedChecks };
}

export function buildDraftBaselineShifts(
  draft: Pick<
    AutoScheduleDraft,
    'departmentId' | 'dates' | 'enabledShiftTypes' | 'minimums' | 'replaceExisting'
  >,
  existingShifts: Shift[]
): { baselineShifts: Shift[]; replacedShiftIds: string[] } {
  const dateSet = new Set(draft.dates);
  const enabledSet = new Set(draft.enabledShiftTypes);
  const activeRoleSet = new Set(draft.minimums.map((m) => m.role));

  if (!draft.replaceExisting) {
    return {
      baselineShifts: existingShifts.filter((s) => s.status !== 'Cancelled'),
      replacedShiftIds: [],
    };
  }

  const replacedShiftIds: string[] = [];
  const baselineShifts: Shift[] = [];

  for (const s of existingShifts) {
    if (s.status === 'Cancelled') continue;
    const roleGroup = mapRequiredRoleToAutoScheduleRole(s.requiredRole);
    const shouldReplace =
      s.departmentId === draft.departmentId &&
      dateSet.has(s.date) &&
      s.shiftType !== 'Corporate' &&
      enabledSet.has(s.shiftType) &&
      (roleGroup !== null && activeRoleSet.has(roleGroup));

    if (shouldReplace) {
      replacedShiftIds.push(s.id);
    } else {
      baselineShifts.push(s);
    }
  }

  return { baselineShifts, replacedShiftIds };
}

export function computeFairnessSummary(params: {
  employees: Employee[];
  departmentId: string;
  dates: string[];
  cells: AutoScheduleDraftCell[];
  baselineShifts: Shift[];
}): AutoScheduleFairnessRow[] {
  const dateSet = new Set(params.dates);
  const activeStaff = params.employees
    .filter(
      (e) =>
        e.departmentId === params.departmentId &&
        e.employmentStatus === 'Active' &&
        e.accountStatus === 'Active' &&
        mapEmployeeToAutoScheduleRole(e) !== null
    )
    .sort((a, b) =>
      a.employeeId.localeCompare(b.employeeId, 'en', { numeric: true })
    );

  const cellByEmpDate = new Map(
    params.cells.map((c) => [`${c.employeeId}::${c.date}`, c])
  );

  return activeStaff.map((emp) => {
    const roleGroup = mapEmployeeToAutoScheduleRole(emp)!;
    let totalShifts = 0;
    let nightShifts = 0;
    let weekendShifts = 0;
    let totalHours = 0;

    // Count draft shifts (which already mirror locked existing shifts if any)
    for (const date of params.dates) {
      const cell = cellByEmpDate.get(`${emp.id}::${date}`);
      if (cell && cell.assignedShift !== 'Off') {
        totalShifts += 1;
        if (cell.assignedShift === 'Night') nightShifts += 1;
        if (isWeekendIST(date)) weekendShifts += 1;
        totalHours += 8;
      }
    }

    // Also include any Corporate or non-cell baseline shifts for that employee in dates
    for (const s of params.baselineShifts) {
      if (
        s.assignedEmployeeId === emp.id &&
        s.status !== 'Cancelled' &&
        dateSet.has(s.date)
      ) {
        const cell = cellByEmpDate.get(`${emp.id}::${s.date}`);
        if (cell && cell.lockedExistingShiftId === s.id) {
          continue; // already counted above
        }
        totalShifts += 1;
        if (s.shiftType === 'Night') nightShifts += 1;
        if (isWeekendIST(s.date)) weekendShifts += 1;
        totalHours += getDurationHours(s.startTime, s.endTime);
      }
    }

    return {
      employeeId: emp.id,
      employeeCode: emp.employeeId,
      employeeName: emp.fullName,
      employeeRole: emp.role,
      roleGroup,
      totalShifts,
      nightShifts,
      weekendShifts,
      totalHours: Math.round(totalHours * 10) / 10,
    };
  });
}

export function generateAutoScheduleDraft(params: {
  department: Department;
  employees: Employee[];
  existingShifts: Shift[];
  leaves: LeaveRequest[];
  settings: SystemSettings;
  startDate: string;
  days: number;
  enabledShiftTypes: RosterShiftType[];
  minimums: AutoScheduleRoleMinimum[];
  replaceExisting: boolean;
  includeEmptyRoles?: boolean;
}): AutoScheduleDraft {
  const {
    department,
    employees,
    existingShifts,
    leaves,
    settings,
    startDate,
    days,
    enabledShiftTypes,
    minimums,
    replaceExisting,
    includeEmptyRoles = false,
  } = params;

  const dates = Array.from({ length: days }, (_, idx) =>
    addDaysIST(startDate, idx)
  );
  const enabledSet = new Set(enabledShiftTypes);

  const { baselineShifts, replacedShiftIds } = buildDraftBaselineShifts(
    {
      departmentId: department.id,
      dates,
      enabledShiftTypes,
      minimums,
      replaceExisting,
    },
    existingShifts
  );

  const activeDeptStaff = employees
    .filter(
      (e) =>
        e.departmentId === department.id &&
        e.employmentStatus === 'Active' &&
        e.accountStatus === 'Active'
    )
    .sort((a, b) =>
      a.employeeId.localeCompare(b.employeeId, 'en', { numeric: true })
    );

  const groupedCircles = new Map<AutoScheduleRole, Employee[]>();
  for (const role of AUTO_SCHEDULE_ROLES) {
    groupedCircles.set(role, []);
  }
  for (const emp of activeDeptStaff) {
    const roleGroup = mapEmployeeToAutoScheduleRole(emp);
    if (roleGroup) {
      groupedCircles.get(roleGroup)!.push(emp);
    }
  }

  // Track shifts placed during generation + non-replaced baseline shifts
  const workingShifts: Shift[] = [...baselineShifts];
  const cells: AutoScheduleDraftCell[] = [];
  const coverReasons: AutoScheduleCoverReason[] = [];
  const unfilledSlots: AutoScheduleUnfilledSlot[] = [];

  // Per-employee night+weekend tally across the draft window for fair cover picks
  const tallyMap = new Map<
    string,
    { nights: number; weekends: number; total: number }
  >();
  for (const emp of activeDeptStaff) {
    tallyMap.set(emp.id, { nights: 0, weekends: 0, total: 0 });
  }
  const dateSet = new Set(dates);
  for (const s of baselineShifts) {
    if (s.assignedEmployeeId && dateSet.has(s.date)) {
      const t = tallyMap.get(s.assignedEmployeeId);
      if (t) {
        t.total += 1;
        if (s.shiftType === 'Night') t.nights += 1;
        if (isWeekendIST(s.date)) t.weekends += 1;
      }
    }
  }

  const recordShiftTally = (empId: string, date: string, shiftType: RosterShiftType) => {
    const t = tallyMap.get(empId);
    if (!t) return;
    t.total += 1;
    if (shiftType === 'Night') t.nights += 1;
    if (isWeekendIST(date)) t.weekends += 1;
  };

  let tempShiftCounter = 1;
  let coverCounter = 1;
  let unfilledCounter = 1;

  for (const roleGroup of AUTO_SCHEDULE_ROLES) {
    const circle = groupedCircles.get(roleGroup) ?? [];
    const minCfg = minimums.find((m) => m.role === roleGroup) ?? {
      role: roleGroup,
      Morning: 0,
      Evening: 0,
      Night: 0,
    };
    const totalMin =
      (enabledSet.has('Morning') ? minCfg.Morning : 0) +
      (enabledSet.has('Evening') ? minCfg.Evening : 0) +
      (enabledSet.has('Night') ? minCfg.Night : 0);

    if (circle.length === 0 && (!includeEmptyRoles || totalMin === 0)) {
      continue;
    }

    for (let d = 0; d < days; d++) {
      const date = dates[d];
      const cellByEmp = new Map<string, AutoScheduleDraftCell>();
      const assignedOnDate = new Set<string>();
      const failedPatternSlots: Array<{
        emp: Employee;
        circleIdx: number;
        shiftType: RosterShiftType;
        reason: string;
      }> = [];

      // Initialize day cells & honour locked existing shifts if !replaceExisting
      for (let i = 0; i < circle.length; i++) {
        const emp = circle[i];
        const rawPattern =
          ROUND_ROBIN_PATTERN[(i + d) % ROUND_ROBIN_PATTERN.length];
        const patternShift: RosterShiftType | 'Off' =
          rawPattern !== 'Off' && enabledSet.has(rawPattern)
            ? rawPattern
            : 'Off';

        const existingToday = !replaceExisting
          ? baselineShifts.find(
              (s) =>
                s.assignedEmployeeId === emp.id &&
                s.departmentId === department.id &&
                s.date === date &&
                s.shiftType !== 'Corporate' &&
                s.status !== 'Cancelled'
            )
          : undefined;

        const cell: AutoScheduleDraftCell = {
          key: `${emp.id}::${date}`,
          employeeId: emp.id,
          employeeCode: emp.employeeId,
          employeeName: emp.fullName,
          employeeRole: emp.role,
          roleGroup,
          date,
          patternShift,
          assignedShift: existingToday
            ? (existingToday.shiftType as RosterShiftType)
            : 'Off',
          requiredRole: roleGroup,
          isCoverAssignment: false,
          isManualEdit: false,
          lockedExistingShiftId: existingToday ? existingToday.id : null,
          note: existingToday ? 'Existing published shift kept' : 'Off',
          coverReason: null,
        };
        cellByEmp.set(emp.id, cell);
        if (existingToday) {
          assignedOnDate.add(emp.id);
        }
      }

      // Step 2 & 3: Assign pattern slots where all scheduling checks pass
      for (let i = 0; i < circle.length; i++) {
        const emp = circle[i];
        const cell = cellByEmp.get(emp.id)!;
        if (cell.lockedExistingShiftId) {
          continue;
        }
        if (cell.patternShift === 'Off') {
          continue;
        }

        const shiftType = cell.patternShift;
        const bounds = getRosterShiftBounds(date, shiftType);
        const check = validateShiftAssignment({
          employee: emp,
          departmentId: department.id,
          requiredRole: roleGroup,
          date,
          startTime: bounds.startTime,
          endTime: bounds.endTime,
          shifts: workingShifts,
          leaves,
          settings,
        });

        if (check.valid) {
          const tempShift: Shift = {
            id: `draft_shift_${tempShiftCounter++}`,
            departmentId: department.id,
            date,
            shiftType,
            startTime: bounds.startTime,
            endTime: bounds.endTime,
            requiredRole: roleGroup,
            assignedEmployeeId: emp.id,
            status: 'Scheduled',
            createdByEmployeeId: 'draft',
            createdAt: '',
            updatedAt: '',
          };
          workingShifts.push(tempShift);
          assignedOnDate.add(emp.id);
          recordShiftTally(emp.id, date, shiftType);
          cell.assignedShift = shiftType;
          cell.note = 'Round-robin pattern';
        } else {
          const shortReason = summarizeValidationReason(check.reasons);
          cell.assignedShift = 'Off';
          cell.note = `Off (${shortReason})`;
          failedPatternSlots.push({
            emp,
            circleIdx: i,
            shiftType,
            reason: shortReason,
          });
        }
      }

      // Step 4 & 5: Cover shortfalls / failed slots up to minimum staffing
      for (const shiftType of ROSTER_SHIFT_TYPES) {
        if (!enabledSet.has(shiftType)) continue;
        const minNeeded = minCfg[shiftType] ?? 0;
        if (minNeeded <= 0) continue;

        const currentCount = workingShifts.filter(
          (s) =>
            s.departmentId === department.id &&
            s.date === date &&
            s.shiftType === shiftType &&
            s.status !== 'Cancelled' &&
            s.assignedEmployeeId !== null &&
            mapRequiredRoleToAutoScheduleRole(s.requiredRole) === roleGroup
        ).length;

        const shortfall = Math.max(0, minNeeded - currentCount);
        const failedForType = failedPatternSlots.filter(
          (f) => f.shiftType === shiftType
        );

        for (let slotIdx = 0; slotIdx < shortfall; slotIdx++) {
          const failedOrigin = failedForType[slotIdx] ?? null;
          const bounds = getRosterShiftBounds(date, shiftType);

          // Find all eligible candidates in the circle not already assigned on this date
          const eligible: Array<{ emp: Employee; circleIdx: number }> = [];
          for (let cIdx = 0; cIdx < circle.length; cIdx++) {
            const cand = circle[cIdx];
            if (assignedOnDate.has(cand.id)) continue;

            const check = validateShiftAssignment({
              employee: cand,
              departmentId: department.id,
              requiredRole: roleGroup,
              date,
              startTime: bounds.startTime,
              endTime: bounds.endTime,
              shifts: workingShifts,
              leaves,
              settings,
            });
            if (check.valid) {
              eligible.push({ emp: cand, circleIdx: cIdx });
            }
          }

          if (eligible.length > 0) {
            const originIdx = failedOrigin ? failedOrigin.circleIdx : -1;
            eligible.sort((a, b) => {
              const ta = tallyMap.get(a.emp.id)!;
              const tb = tallyMap.get(b.emp.id)!;
              const nwDiff = ta.nights + ta.weekends - (tb.nights + tb.weekends);
              if (nwDiff !== 0) return nwDiff;
              const totDiff = ta.total - tb.total;
              if (totDiff !== 0) return totDiff;
              if (originIdx >= 0) {
                const distA =
                  (a.circleIdx - originIdx - 1 + circle.length) % circle.length;
                const distB =
                  (b.circleIdx - originIdx - 1 + circle.length) % circle.length;
                return distA - distB;
              }
              return a.circleIdx - b.circleIdx;
            });

            const picked = eligible[0].emp;
            const pickedTally = tallyMap.get(picked.id)!;
            const nwBefore = pickedTally.nights + pickedTally.weekends;

            const coverReasonText = failedOrigin
              ? `${picked.fullName} (${picked.employeeId}) covered ${shiftType} on ${formatISTDate(date)} because ${failedOrigin.emp.fullName} (${failedOrigin.emp.employeeId}) became Off (${failedOrigin.reason}); chosen for fewest night/weekend shifts so far (${nwBefore}).`
              : `${picked.fullName} (${picked.employeeId}) covered ${shiftType} on ${formatISTDate(date)} to meet minimum staffing (${minNeeded} ${roleGroup}) while other circle members rotated elsewhere; chosen for fewest night/weekend shifts so far (${nwBefore}).`;

            const coverShift: Shift = {
              id: `draft_shift_${tempShiftCounter++}`,
              departmentId: department.id,
              date,
              shiftType,
              startTime: bounds.startTime,
              endTime: bounds.endTime,
              requiredRole: roleGroup,
              assignedEmployeeId: picked.id,
              status: 'Scheduled',
              notes: coverReasonText,
              createdByEmployeeId: 'draft',
              createdAt: '',
              updatedAt: '',
            };
            workingShifts.push(coverShift);
            assignedOnDate.add(picked.id);
            recordShiftTally(picked.id, date, shiftType);

            const pickedCell = cellByEmp.get(picked.id)!;
            pickedCell.assignedShift = shiftType;
            pickedCell.isCoverAssignment = true;
            pickedCell.note = failedOrigin
              ? `Cover for ${failedOrigin.emp.employeeId}`
              : 'Cover (min staffing)';
            pickedCell.coverReason = coverReasonText;

            coverReasons.push({
              id: `cover_${coverCounter++}`,
              date,
              shiftType,
              roleGroup,
              coverEmployeeId: picked.id,
              coverEmployeeCode: picked.employeeId,
              coverEmployeeName: picked.fullName,
              replacedEmployeeId: failedOrigin?.emp.id ?? null,
              replacedEmployeeCode: failedOrigin?.emp.employeeId ?? null,
              replacedEmployeeName: failedOrigin?.emp.fullName ?? null,
              failureSummary: failedOrigin
                ? failedOrigin.reason
                : 'Pattern rotation gap',
              reason: coverReasonText,
            });
          } else {
            const diag = buildUnfilledReason(
              roleGroup,
              circle,
              date,
              shiftType,
              workingShifts,
              leaves,
              settings,
              assignedOnDate,
              settings.minRestHours
            );
            const reasonPrefix = failedOrigin
              ? `${failedOrigin.emp.fullName} (${failedOrigin.emp.employeeId}) became Off (${failedOrigin.reason}); `
              : '';
            unfilledSlots.push({
              id: `unfilled_${unfilledCounter++}`,
              date,
              shiftType,
              roleGroup,
              reason: reasonPrefix + diag.reason,
              failedChecks: diag.failedChecks,
            });
          }
        }
      }

      for (const emp of circle) {
        cells.push(cellByEmp.get(emp.id)!);
      }
    }
  }

  const fairnessSummary = computeFairnessSummary({
    employees,
    departmentId: department.id,
    dates,
    cells,
    baselineShifts,
  });

  return {
    id: `draft_${department.id}_${startDate}_${days}`,
    departmentId: department.id,
    departmentName: department.name,
    startDate,
    days,
    dates,
    enabledShiftTypes: [...enabledShiftTypes],
    minimums: minimums.map((m) => ({ ...m })),
    replaceExisting,
    replacedShiftIds,
    cells,
    coverReasons,
    unfilledSlots,
    fairnessSummary,
    generatedAt: new Date().toISOString(),
  };
}

export function applyManualDraftCellEdit(params: {
  draft: AutoScheduleDraft;
  employeeId: string;
  date: string;
  newShift: RosterShiftType | 'Off';
  employees: Employee[];
  existingShifts: Shift[];
  leaves: LeaveRequest[];
  settings: SystemSettings;
}): { draft: AutoScheduleDraft; error: string | null } {
  const {
    draft,
    employeeId,
    date,
    newShift,
    employees,
    existingShifts,
    leaves,
    settings,
  } = params;

  const targetCell = draft.cells.find(
    (c) => c.employeeId === employeeId && c.date === date
  );
  if (!targetCell) {
    return { draft, error: 'Cell not found in draft.' };
  }
  if (targetCell.lockedExistingShiftId) {
    return {
      draft,
      error:
        'This cell has an existing published shift. Enable "Replace existing shifts" and regenerate to overwrite published shifts.',
    };
  }
  if (targetCell.assignedShift === newShift) {
    return { draft, error: null };
  }

  const { baselineShifts } = buildDraftBaselineShifts(draft, existingShifts);
  const emp = employees.find((e) => e.id === employeeId) ?? null;
  if (!emp) {
    return { draft, error: 'Employee not found.' };
  }

  // Reconstruct all other draft shifts besides the target cell
  const otherDraftShifts: Shift[] = [];
  let idx = 1;
  for (const cell of draft.cells) {
    if (cell.employeeId === employeeId && cell.date === date) continue;
    if (cell.lockedExistingShiftId) continue;
    if (cell.assignedShift === 'Off') continue;
    const bounds = getRosterShiftBounds(cell.date, cell.assignedShift);
    otherDraftShifts.push({
      id: `draft_eval_${idx++}`,
      departmentId: draft.departmentId,
      date: cell.date,
      shiftType: cell.assignedShift,
      startTime: bounds.startTime,
      endTime: bounds.endTime,
      requiredRole: cell.requiredRole,
      assignedEmployeeId: cell.employeeId,
      status: 'Scheduled',
      createdByEmployeeId: 'draft',
      createdAt: '',
      updatedAt: '',
    });
  }

  const combinedShifts = [...baselineShifts, ...otherDraftShifts];

  if (newShift !== 'Off') {
    const bounds = getRosterShiftBounds(date, newShift);
    const check = validateShiftAssignment({
      employee: emp,
      departmentId: draft.departmentId,
      requiredRole: targetCell.requiredRole,
      date,
      startTime: bounds.startTime,
      endTime: bounds.endTime,
      shifts: combinedShifts,
      leaves,
      settings,
    });
    if (!check.valid) {
      return {
        draft,
        error: check.reasons.join(' '),
      };
    }
  }

  const updatedCells = draft.cells.map((cell) => {
    if (cell.employeeId !== employeeId || cell.date !== date) return cell;
    return {
      ...cell,
      assignedShift: newShift,
      isManualEdit: true,
      isCoverAssignment: false,
      note:
        newShift === 'Off'
          ? 'Manually set to Off'
          : `Manually edited to ${newShift}`,
      coverReason: null,
    };
  });

  // Recompute unfilled slots after manual edit so counts stay completely accurate
  const nextWorkingShifts = [...baselineShifts];
  let nIdx = 1;
  for (const cell of updatedCells) {
    if (cell.lockedExistingShiftId || cell.assignedShift === 'Off') continue;
    const bounds = getRosterShiftBounds(cell.date, cell.assignedShift);
    nextWorkingShifts.push({
      id: `draft_eval_${nIdx++}`,
      departmentId: draft.departmentId,
      date: cell.date,
      shiftType: cell.assignedShift,
      startTime: bounds.startTime,
      endTime: bounds.endTime,
      requiredRole: cell.requiredRole,
      assignedEmployeeId: cell.employeeId,
      status: 'Scheduled',
      createdByEmployeeId: 'draft',
      createdAt: '',
      updatedAt: '',
    });
  }

  const enabledSet = new Set(draft.enabledShiftTypes);
  const nextUnfilled: AutoScheduleUnfilledSlot[] = [];
  let unfilledCounter = 1;

  for (const roleGroup of AUTO_SCHEDULE_ROLES) {
    const circle = employees
      .filter(
        (e) =>
          e.departmentId === draft.departmentId &&
          e.employmentStatus === 'Active' &&
          e.accountStatus === 'Active' &&
          mapEmployeeToAutoScheduleRole(e) === roleGroup
      )
      .sort((a, b) =>
        a.employeeId.localeCompare(b.employeeId, 'en', { numeric: true })
      );
    const minCfg = draft.minimums.find((m) => m.role === roleGroup);
    if (!minCfg) continue;

    for (const dDate of draft.dates) {
      const assignedOnDate = new Set(
        updatedCells
          .filter(
            (c) =>
              c.roleGroup === roleGroup &&
              c.date === dDate &&
              c.assignedShift !== 'Off'
          )
          .map((c) => c.employeeId)
      );

      for (const sType of ROSTER_SHIFT_TYPES) {
        if (!enabledSet.has(sType)) continue;
        const reqMin = minCfg[sType] ?? 0;
        if (reqMin <= 0) continue;

        const count = nextWorkingShifts.filter(
          (s) =>
            s.departmentId === draft.departmentId &&
            s.date === dDate &&
            s.shiftType === sType &&
            s.status !== 'Cancelled' &&
            s.assignedEmployeeId !== null &&
            mapRequiredRoleToAutoScheduleRole(s.requiredRole) === roleGroup
        ).length;

        const shortfall = Math.max(0, reqMin - count);
        for (let k = 0; k < shortfall; k++) {
          const diag = buildUnfilledReason(
            roleGroup,
            circle,
            dDate,
            sType,
            nextWorkingShifts,
            leaves,
            settings,
            assignedOnDate,
            settings.minRestHours
          );
          nextUnfilled.push({
            id: `unfilled_${unfilledCounter++}`,
            date: dDate,
            shiftType: sType,
            roleGroup,
            reason: diag.reason,
            failedChecks: diag.failedChecks,
          });
        }
      }
    }
  }

  const fairnessSummary = computeFairnessSummary({
    employees,
    departmentId: draft.departmentId,
    dates: draft.dates,
    cells: updatedCells,
    baselineShifts,
  });

  return {
    draft: {
      ...draft,
      cells: updatedCells,
      unfilledSlots: nextUnfilled,
      fairnessSummary,
    },
    error: null,
  };
}
