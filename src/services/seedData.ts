import type {
  AttendanceException,
  AttendanceRecord,
  AuditLogEntry,
  CareGridDatabase,
  Department,
  EmergencyRequest,
  Employee,
  Invitation,
  LeaveRequest,
  NotificationItem,
  PatientFeedback,
  Role,
  RosterShiftType,
  SelfReview,
  Shift,
  ShiftType,
  StaffGroup,
  SystemSettings,
} from '../types/caregrid';
import {
  DEFAULT_AUTO_SCHEDULE_DEFAULTS,
  generateAutoScheduleDraft,
  getRosterShiftBounds,
  mapEmployeeToAutoScheduleRole,
} from '../utils/autoScheduleRules';
import { generateSecureToken, hashPassword } from '../utils/crypto';
import { validateShiftAssignment } from '../utils/shiftRules';
import {
  addDaysIST,
  buildISTTimestamp,
  getDayOfWeekIST,
  getShiftBounds,
  getTodayIST,
  getWeekStartMondayIST,
} from '../utils/time';
import { calculateWorkloadAssessments } from '../utils/workloadRules';

const HOSPITAL_NAME = 'CareGrid City Hospital, Bengaluru';

interface SeedStaffSpec {
  empId: string;
  name: string;
  dept: string;
  group: StaffGroup;
  roleOverride?: Role;
  specialty: string;
}

const DEPARTMENT_SPECS: Array<{
  name: string;
  code: string;
  category: Department['category'];
  description: string;
}> = [
  { name: 'Emergency', code: 'EMER', category: 'Clinical', description: '24/7 trauma, triage, and acute emergency care unit.' },
  { name: 'Cardiology', code: 'CARD', category: 'Clinical', description: 'Cardiac care, catheterisation lab, and inpatient telemetry.' },
  { name: 'Neurology', code: 'NEUR', category: 'Clinical', description: 'Stroke response, neuro-monitoring, and inpatient neurology.' },
  { name: 'Orthopaedics', code: 'ORTH', category: 'Clinical', description: 'Musculoskeletal trauma, joint replacement, and post-op ward.' },
  { name: 'General Medicine', code: 'GMED', category: 'Clinical', description: 'Internal medicine wards and acute medical admissions.' },
  { name: 'Paediatrics', code: 'PAED', category: 'Clinical', description: 'Neonatal and paediatric inpatient and outpatient care.' },
  { name: 'ICU', code: 'ICU', category: 'Clinical', description: 'Adult intensive care and high-dependency critical care.' },
  { name: 'Radiology', code: 'RADI', category: 'Allied', description: 'CT, MRI, ultrasound, and diagnostic imaging operations.' },
  { name: 'Surgery', code: 'SURG', category: 'Clinical', description: 'Operating theatres, perioperative nursing, and surgical wards.' },
  { name: 'Laboratory', code: 'LAB', category: 'Allied', description: 'Clinical pathology, biochemistry, microbiology, and blood bank.' },
  { name: 'Pharmacy', code: 'PHAR', category: 'Allied', description: 'Inpatient clinical pharmacy, dispensing, and sterile compounding.' },
  { name: 'Physiotherapy', code: 'PHYS', category: 'Allied', description: 'Inpatient mobility rehabilitation and respiratory therapy.' },
  { name: 'HR', code: 'HR', category: 'Corporate & Support', description: 'People operations, credentialing, and workforce administration.' },
  { name: 'Finance', code: 'FIN', category: 'Corporate & Support', description: 'Hospital billing, payroll, and financial planning.' },
  { name: 'IT', code: 'IT', category: 'Corporate & Support', description: 'Clinical systems, network infrastructure, and workstation support.' },
  { name: 'Facilities', code: 'FAC', category: 'Corporate & Support', description: 'HVAC, power backup, medical gas, and building engineering.' },
  { name: 'Front Office', code: 'FRNT', category: 'Corporate & Support', description: 'Reception, patient registration, and admissions coordination.' },
  { name: 'Biomedical Engineering', code: 'BIOM', category: 'Allied', description: 'Medical device calibration, preventive maintenance, and ICU support.' },
  { name: 'Housekeeping', code: 'HSKP', category: 'Corporate & Support', description: 'Infection-control sanitation and clinical ward turnover.' },
  { name: 'Security', code: 'SEC', category: 'Corporate & Support', description: 'Campus access control, emergency perimeter, and kiosk safety.' },
];

const STAFF_SPECS: SeedStaffSpec[] = [
  // DOCTORS (CG001 - CG012)
  { empId: 'CG001', name: 'Aarav Rao', dept: 'Emergency', group: 'Doctors', roleOverride: 'Department Head', specialty: 'Emergency Medicine' },
  { empId: 'CG002', name: 'Ananya Shetty', dept: 'Cardiology', group: 'Doctors', specialty: 'Interventional Cardiology' },
  { empId: 'CG003', name: 'Vihaan Nair', dept: 'Neurology', group: 'Doctors', specialty: 'Neurology & Stroke' },
  { empId: 'CG004', name: 'Ishita Menon', dept: 'Orthopaedics', group: 'Doctors', specialty: 'Orthopaedic Trauma' },
  { empId: 'CG005', name: 'Kabir Joshi', dept: 'General Medicine', group: 'Doctors', specialty: 'Internal Medicine' },
  { empId: 'CG006', name: 'Meera Kulkarni', dept: 'Paediatrics', group: 'Doctors', specialty: 'Paediatrics & Neonatology' },
  { empId: 'CG007', name: 'Rohan Iyer', dept: 'ICU', group: 'Doctors', specialty: 'Critical Care Medicine' },
  { empId: 'CG008', name: 'Diya Reddy', dept: 'Radiology', group: 'Doctors', specialty: 'Diagnostic Radiology' },
  { empId: 'CG009', name: 'Arjun Das', dept: 'Surgery', group: 'Doctors', specialty: 'General Surgery' },
  { empId: 'CG010', name: 'Saanvi Patil', dept: 'Emergency', group: 'Doctors', specialty: 'Emergency Medicine' },
  { empId: 'CG011', name: 'Neil Thomas', dept: 'Cardiology', group: 'Doctors', specialty: 'Cardiac Electrophysiology' },
  { empId: 'CG012', name: 'Tara Bhat', dept: 'General Medicine', group: 'Doctors', specialty: 'Internal Medicine' },

  // NURSES (CG013 - CG024)
  { empId: 'CG013', name: 'Aditi Rao', dept: 'Emergency', group: 'Nurses', specialty: 'Emergency & Trauma Nursing' },
  { empId: 'CG014', name: 'Kavya Shetty', dept: 'Cardiology', group: 'Nurses', specialty: 'Cardiac Care Nursing' },
  { empId: 'CG015', name: 'Nisha Menon', dept: 'ICU', group: 'Nurses', specialty: 'Critical Care Nursing' },
  { empId: 'CG016', name: 'Riya Nair', dept: 'Paediatrics', group: 'Nurses', specialty: 'Paediatric Nursing' },
  { empId: 'CG017', name: 'Pooja Iyer', dept: 'Surgery', group: 'Nurses', roleOverride: 'Duty Manager', specialty: 'Perioperative & Duty Operations' },
  { empId: 'CG018', name: 'Sneha Das', dept: 'General Medicine', group: 'Nurses', specialty: 'Medical Ward Nursing' },
  { empId: 'CG019', name: 'Maya Joshi', dept: 'Emergency', group: 'Nurses', specialty: 'Emergency Care' },
  { empId: 'CG020', name: 'Anika Reddy', dept: 'ICU', group: 'Nurses', specialty: 'Critical Care Nursing' },
  { empId: 'CG021', name: 'Divya Patil', dept: 'Neurology', group: 'Nurses', specialty: 'Neurosciences Nursing' },
  { empId: 'CG022', name: 'Neha Bhat', dept: 'Orthopaedics', group: 'Nurses', specialty: 'Orthopaedic Care Nursing' },
  { empId: 'CG023', name: 'Isha Thomas', dept: 'Emergency', group: 'Nurses', specialty: 'Triage & Acute Care' },
  { empId: 'CG024', name: 'Zara Kulkarni', dept: 'Paediatrics', group: 'Nurses', specialty: 'Paediatric ICU Nursing' },

  // ALLIED (CG025 - CG032)
  { empId: 'CG025', name: 'Kiran Rao', dept: 'Laboratory', group: 'Allied Medical Staff', specialty: 'Clinical Pathology' },
  { empId: 'CG026', name: 'Leela Shetty', dept: 'Radiology', group: 'Allied Medical Staff', specialty: 'MRI & CT Imaging' },
  { empId: 'CG027', name: 'Nikhil Menon', dept: 'Pharmacy', group: 'Allied Medical Staff', specialty: 'Clinical Pharmacy' },
  { empId: 'CG028', name: 'Suma Nair', dept: 'Physiotherapy', group: 'Allied Medical Staff', specialty: 'Cardiopulmonary Rehab' },
  { empId: 'CG029', name: 'Varun Iyer', dept: 'Biomedical Engineering', group: 'Allied Medical Staff', specialty: 'Life-Support Systems' },
  { empId: 'CG030', name: 'Ritu Das', dept: 'Laboratory', group: 'Allied Medical Staff', specialty: 'Haematology & Blood Bank' },
  { empId: 'CG031', name: 'Aman Joshi', dept: 'Radiology', group: 'Allied Medical Staff', specialty: 'Diagnostic Radiography' },
  { empId: 'CG032', name: 'Pavan Reddy', dept: 'Pharmacy', group: 'Allied Medical Staff', specialty: 'Inpatient Dispensing' },

  // CORPORATE / OPERATIONS (CG033 - CG040)
  { empId: 'CG033', name: 'Anil Patil', dept: 'HR', group: 'Corporate/Operations', roleOverride: 'Hospital Admin', specialty: 'Hospital Administration & HR' },
  { empId: 'CG034', name: 'Shreya Bhat', dept: 'Finance', group: 'Corporate/Operations', specialty: 'Hospital Finance' },
  { empId: 'CG035', name: 'Rahul Thomas', dept: 'IT', group: 'Corporate/Operations', specialty: 'Clinical IT Infrastructure' },
  { empId: 'CG036', name: 'Nandini Rao', dept: 'Facilities', group: 'Corporate/Operations', specialty: 'Hospital Facilities' },
  { empId: 'CG037', name: 'Gopal Shetty', dept: 'Front Office', group: 'Corporate/Operations', specialty: 'Admissions & Reception' },
  { empId: 'CG038', name: 'Farah Menon', dept: 'Housekeeping', group: 'Corporate/Operations', specialty: 'Clinical Hygiene Operations' },
  { empId: 'CG039', name: 'Suresh Nair', dept: 'Security', group: 'Corporate/Operations', specialty: 'Campus Security' },
  { empId: 'CG040', name: 'Latha Iyer', dept: 'Biomedical Engineering', group: 'Corporate/Operations', specialty: 'Equipment Inventory & Ops' },
];

function defaultRoleForGroup(group: StaffGroup): Role {
  switch (group) {
    case 'Doctors':
      return 'Doctor';
    case 'Nurses':
      return 'Nurse';
    case 'Allied Medical Staff':
      return 'Allied Medical Staff';
    case 'Corporate/Operations':
      return 'Corporate/Operations Staff';
  }
}

function shiftTypeToBounds(
  dateStr: string,
  shiftType: ShiftType
): { startTime: string; endTime: string } {
  switch (shiftType) {
    case 'Morning':
      return getShiftBounds(dateStr, 7, 0, 15, 0);
    case 'Evening':
      return getShiftBounds(dateStr, 15, 0, 23, 0);
    case 'Night':
      return getShiftBounds(dateStr, 23, 0, 7, 0);
    case 'Corporate':
      return getShiftBounds(dateStr, 9, 0, 17, 0);
  }
}

export function createDefaultSettings(nowIso: string): SystemSettings {
  return {
    hospitalName: HOSPITAL_NAME,
    hospitalShortName: 'CareGrid City Hospital',
    // Default placeholder coordinates in Bengaluru
    geofenceLat: 12.9716,
    geofenceLng: 77.5946,
    geofenceRadiusMeters: 150,
    maxGpsAccuracyMeters: 50,
    geofenceConfiguredByAdmin: false,
    qrRefreshSeconds: 45,
    attendancePoints: ['Main Entrance', 'Emergency Gate', 'Outpatient Lobby'],
    defaultAttendancePoint: 'Main Entrance',
    minRestHours: 11,
    maxWeeklyHours: 48,
    workloadWeights: {
      consecutiveDaysThreshold: 3,
      pointsPerExtraConsecutiveDay: 10,
      pointsPerNightShift7d: 8,
      pointsFor24hOver12h: 15,
      pointsPerShortRestGap: 15,
      pointsPerWeeklyHourOverMax: 2,
      pointsForOvertimeAbovePeerAvg: 5,
    },
    autoScheduleDefaults: DEFAULT_AUTO_SCHEDULE_DEFAULTS.map((d) => ({ ...d })),
    testToolsEnabled: false,
    testLocationMode: 'inside',
    updatedAt: nowIso,
  };
}

export async function buildSeedDatabase(
  referenceDate: Date = new Date()
): Promise<CareGridDatabase> {
  const today = getTodayIST(referenceDate);
  const tomorrow = addDaysIST(today, 1);
  const yesterday = addDaysIST(today, -1);
  const nowIso = referenceDate.toISOString();

  const settings = createDefaultSettings(nowIso);

  const departments: Department[] = DEPARTMENT_SPECS.map((spec, idx) => ({
    id: `dept_${String(idx + 1).padStart(2, '0')}`,
    name: spec.name,
    code: spec.code,
    category: spec.category,
    headEmployeeId: spec.name === 'Emergency' ? 'emp_CG001' : null,
    description: spec.description,
    isSeeded: true,
  }));

  const deptByName = new Map(departments.map((d) => [d.name, d]));

  // Hash shared development password once per user with distinct random salts
  const employees: Employee[] = await Promise.all(
    STAFF_SPECS.map(async (spec, idx) => {
      const dept = deptByName.get(spec.dept)!;
      const num = spec.empId.replace('CG', '');
      const phoneSuffix = String(10000 + idx * 137).padStart(5, '0');
      const passwordHash = await hashPassword('CareGrid@2026');
      return {
        id: `emp_${spec.empId}`,
        employeeId: spec.empId,
        fullName: spec.name,
        email: `cg${num.toLowerCase()}@example.test`,
        phone: `+91 98450 ${phoneSuffix}`,
        role: spec.roleOverride ?? defaultRoleForGroup(spec.group),
        staffGroup: spec.group,
        departmentId: dept.id,
        specialty: spec.specialty,
        hospitalName: HOSPITAL_NAME,
        employmentStatus: 'Active',
        accountStatus: 'Active',
        passwordHash,
        isSeeded: true,
        createdAt: buildISTTimestamp(addDaysIST(today, -30), 9, 0),
        updatedAt: nowIso,
      };
    })
  );

  const empByCode = new Map(employees.map((e) => [e.employeeId, e]));
  const aditi = empByCode.get('CG013')!;
  const sneha = empByCode.get('CG018')!;
  const divya = empByCode.get('CG021')!;
  const emergencyDept = deptByName.get('Emergency')!;

  // Leave Requests (Scenarios 1 & 8) created before round-robin run so approved leave is respected
  const leaveRequests: LeaveRequest[] = [
    {
      id: 'leave_001',
      employeeId: aditi.id,
      departmentId: aditi.departmentId,
      leaveType: 'Planned Leave',
      urgent: false,
      startDate: tomorrow,
      endDate: tomorrow,
      reason: 'Family commitment in Mysuru (approved in advance).',
      status: 'Approved',
      submittedAt: buildISTTimestamp(addDaysIST(today, -4), 11, 20),
      reviewedByEmployeeId: 'emp_CG017',
      reviewedAt: buildISTTimestamp(addDaysIST(today, -3), 14, 10),
      reviewComment: 'Approved. Emergency replacement request raised for morning shift.',
      replacementAssignedEmployeeId: null,
      isSeeded: true,
    },
    {
      id: 'leave_002',
      employeeId: sneha.id,
      departmentId: sneha.departmentId,
      leaveType: 'Planned Leave',
      urgent: false,
      startDate: addDaysIST(today, 3),
      endDate: addDaysIST(today, 4),
      reason: 'Attending nursing accreditation workshop.',
      status: 'Pending',
      submittedAt: buildISTTimestamp(yesterday, 16, 45),
      reviewedByEmployeeId: null,
      reviewedAt: null,
      reviewComment: null,
      replacementAssignedEmployeeId: null,
      isSeeded: true,
    },
  ];

  // Deterministic shifts for -14 days to +14 days relative to today
  let shifts: Shift[] = [];
  let shiftCounter = 1;

  const pushShift = (params: {
    emp: Employee | null;
    departmentId: string;
    date: string;
    shiftType: ShiftType;
    requiredRole: Role;
    status?: Shift['status'];
    notes?: string;
  }): Shift => {
    const bounds = shiftTypeToBounds(params.date, params.shiftType);
    const computedStatus: Shift['status'] =
      params.status ??
      (params.date < today && params.emp ? 'Completed' : 'Scheduled');
    const shift: Shift = {
      id: `shift_${String(shiftCounter++).padStart(4, '0')}`,
      departmentId: params.departmentId,
      date: params.date,
      shiftType: params.shiftType,
      startTime: bounds.startTime,
      endTime: bounds.endTime,
      requiredRole: params.requiredRole,
      assignedEmployeeId: params.emp ? params.emp.id : null,
      status: computedStatus,
      notes: params.notes,
      createdByEmployeeId: 'emp_CG017',
      createdAt: buildISTTimestamp(addDaysIST(today, -15), 10, 0),
      updatedAt: nowIso,
      isSeeded: true,
    };
    shifts.push(shift);
    return shift;
  };

  // 1. Generate seeded clinical & allied shifts using the Round-Robin Circle algorithm (Section 7B)
  const seedStartDate = addDaysIST(today, -14);
  for (const dept of departments) {
    if (dept.category === 'Corporate & Support') continue;

    const deptStaff = employees.filter(
      (e) =>
        e.departmentId === dept.id &&
        e.employmentStatus === 'Active' &&
        e.accountStatus === 'Active'
    );
    const rolesInDept = new Set(
      deptStaff
        .map((e) => mapEmployeeToAutoScheduleRole(e))
        .filter((r): r is NonNullable<typeof r> => r !== null)
    );
    if (rolesInDept.size === 0) continue;

    const deptMinimums = settings.autoScheduleDefaults.map((def) =>
      rolesInDept.has(def.role)
        ? { ...def }
        : { role: def.role, Morning: 0, Evening: 0, Night: 0 }
    );

    const draft = generateAutoScheduleDraft({
      department: dept,
      employees,
      existingShifts: shifts,
      leaves: leaveRequests,
      settings,
      startDate: seedStartDate,
      days: 29, // -14 .. +14
      enabledShiftTypes: ['Morning', 'Evening', 'Night'],
      minimums: deptMinimums,
      replaceExisting: false,
    });

    for (const cell of draft.cells) {
      if (cell.assignedShift === 'Off' || cell.lockedExistingShiftId) continue;
      const emp = employees.find((e) => e.id === cell.employeeId) ?? null;
      pushShift({
        emp,
        departmentId: dept.id,
        date: cell.date,
        shiftType: cell.assignedShift,
        requiredRole: cell.requiredRole,
        notes: cell.coverReason ?? (cell.isCoverAssignment ? cell.note : undefined),
      });
    }

    // Honest Unfilled slots (for example, Emergency has only 3 nurses so some night slots stay Unfilled)
    for (const unfilled of draft.unfilledSlots) {
      pushShift({
        emp: null,
        departmentId: dept.id,
        date: unfilled.date,
        shiftType: unfilled.shiftType,
        requiredRole: unfilled.roleGroup,
        status: 'Uncovered',
        notes: `Unfilled (${unfilled.roleGroup}): ${unfilled.reason}`,
      });
    }
  }

  // 2. Corporate/Operations staff: standard Mon-Fri 09:00-17:00
  for (const emp of employees) {
    if (emp.staffGroup !== 'Corporate/Operations') continue;
    for (let d = -14; d <= 14; d++) {
      const dateStr = addDaysIST(today, d);
      const dow = getDayOfWeekIST(dateStr);
      if (dow >= 1 && dow <= 5) {
        pushShift({
          emp,
          departmentId: emp.departmentId,
          date: dateStr,
          shiftType: 'Corporate',
          requiredRole: emp.role,
        });
      }
    }
  }

  // 3. Apply Section 14 fixed scenarios as explicit overrides
  const thisWeekStart = getWeekStartMondayIST(today);
  const thisWeekEnd = addDaysIST(thisWeekStart, 6);

  const overrideEmpIds = new Set([
    'emp_CG015',
    'emp_CG019',
    'emp_CG024',
    'emp_CG002',
  ]);
  shifts = shifts.filter(
    (s) => !s.assignedEmployeeId || !overrideEmpIds.has(s.assignedEmployeeId)
  );
  // Scenario 1: Ensure CG013 Aditi Rao has no shift tomorrow (approved leave)
  shifts = shifts.filter(
    (s) => !(s.assignedEmployeeId === aditi.id && s.date === tomorrow)
  );

  // Scenario 6: CG015 Nisha Menon -> exact workload score 62
  // 6 consecutive days ending today (today-5 .. today), 4 Night shifts in last 7 days,
  // 0 short rest gaps (<11h), 48h weekly total -> 3*10 + 4*8 = 62.
  {
    const nisha = empByCode.get('CG015')!;
    for (let d = -14; d <= 14; d++) {
      const dateStr = addDaysIST(today, d);
      if (d >= -12 && d <= -8) {
        pushShift({
          emp: nisha,
          departmentId: nisha.departmentId,
          date: dateStr,
          shiftType: 'Morning',
          requiredRole: 'Nurse',
        });
      } else if (d === -5) {
        pushShift({
          emp: nisha,
          departmentId: nisha.departmentId,
          date: dateStr,
          shiftType: 'Morning',
          requiredRole: 'Nurse',
        });
      } else if (d === -4) {
        pushShift({
          emp: nisha,
          departmentId: nisha.departmentId,
          date: dateStr,
          shiftType: 'Evening',
          requiredRole: 'Nurse',
        });
      } else if (d >= -3 && d <= 0) {
        pushShift({
          emp: nisha,
          departmentId: nisha.departmentId,
          date: dateStr,
          shiftType: 'Night',
          requiredRole: 'Nurse',
        });
      } else if (d >= 3 && d <= 7) {
        pushShift({
          emp: nisha,
          departmentId: nisha.departmentId,
          date: dateStr,
          shiftType: 'Morning',
          requiredRole: 'Nurse',
        });
      } else if (d >= 10 && d <= 14) {
        pushShift({
          emp: nisha,
          departmentId: nisha.departmentId,
          date: dateStr,
          shiftType: 'Evening',
          requiredRole: 'Nurse',
        });
      }
    }
  }

  // Scenario 3: CG019 Maya Joshi ELIGIBLE tomorrow morning (07:00-15:00)
  {
    const maya = empByCode.get('CG019')!;
    for (let d = -14; d <= 14; d++) {
      const dateStr = addDaysIST(today, d);
      if ((d >= -12 && d <= -8) || (d >= -4 && d <= 0) || (d >= 4 && d <= 8)) {
        pushShift({
          emp: maya,
          departmentId: maya.departmentId,
          date: dateStr,
          shiftType: 'Morning',
          requiredRole: 'Nurse',
        });
      }
    }
  }

  // Scenario 4: CG024 Zara Kulkarni INELIGIBLE tomorrow morning (different dept + Night tonight ending 07:00)
  {
    const zara = empByCode.get('CG024')!;
    for (let d = -14; d <= 14; d++) {
      const dateStr = addDaysIST(today, d);
      if (d === 0) {
        pushShift({
          emp: zara,
          departmentId: zara.departmentId,
          date: dateStr,
          shiftType: 'Night',
          requiredRole: 'Nurse',
        });
      } else if ((d >= -11 && d <= -7) || (d >= -3 && d <= -1) || (d >= 4 && d <= 7)) {
        pushShift({
          emp: zara,
          departmentId: zara.departmentId,
          date: dateStr,
          shiftType: 'Evening',
          requiredRole: 'Nurse',
        });
      }
    }
  }

  // Scenario 5: CG002 Ananya Shetty has EXACTLY ONE scheduled night shift this week
  {
    const ananya = empByCode.get('CG002')!;
    let assignedNightThisWeek = false;
    for (let d = -14; d <= 14; d++) {
      const dateStr = addDaysIST(today, d);
      const dow = getDayOfWeekIST(dateStr);
      if (dow === 0 || dow === 6) continue;
      let shiftType: ShiftType = 'Morning';
      if (dateStr >= thisWeekStart && dateStr <= thisWeekEnd) {
        if (!assignedNightThisWeek && dateStr >= today) {
          shiftType = 'Night';
          assignedNightThisWeek = true;
        } else {
          shiftType = 'Morning';
        }
      } else {
        shiftType = d % 3 === 0 ? 'Evening' : 'Morning';
      }
      pushShift({
        emp: ananya,
        departmentId: ananya.departmentId,
        date: dateStr,
        shiftType,
        requiredRole: 'Doctor',
      });
    }
    if (!assignedNightThisWeek) {
      pushShift({
        emp: ananya,
        departmentId: ananya.departmentId,
        date: today,
        shiftType: 'Night',
        requiredRole: 'Doctor',
      });
    }
  }

  // Ensure key test users (CG001, CG017, CG025) have a valid shift TODAY for attendance scanning
  const ensureTodayShift = (empId: string, preferredType: RosterShiftType, requiredRole: Role) => {
    const emp = empByCode.get(empId)!;
    const hasToday = shifts.some(
      (s) => s.assignedEmployeeId === emp.id && s.date === today && s.status !== 'Cancelled'
    );
    if (hasToday) return;

    const candidates: RosterShiftType[] = [preferredType, 'Morning', 'Evening', 'Night'];
    for (const candidateType of candidates) {
      const bounds = getRosterShiftBounds(today, candidateType);
      const check = validateShiftAssignment({
        employee: emp,
        departmentId: emp.departmentId,
        requiredRole,
        date: today,
        startTime: bounds.startTime,
        endTime: bounds.endTime,
        shifts,
        leaves: leaveRequests,
        settings,
      });
      if (check.valid) {
        pushShift({
          emp,
          departmentId: emp.departmentId,
          date: today,
          shiftType: candidateType,
          requiredRole,
        });
        return;
      }
    }
  };
  ensureTodayShift('CG001', 'Morning', 'Doctor');
  ensureTodayShift('CG017', 'Morning', 'Nurse');
  ensureTodayShift('CG025', 'Morning', 'Allied Medical Staff');

  // Scenario 1: Uncovered Emergency Morning shift tomorrow (from CG013 approved leave)
  const existingUncoveredMorning = shifts.find(
    (s) =>
      s.departmentId === emergencyDept.id &&
      s.date === tomorrow &&
      s.shiftType === 'Morning' &&
      s.requiredRole === 'Nurse' &&
      s.status === 'Uncovered'
  );
  const uncoveredEmergencyShift =
    existingUncoveredMorning ??
    pushShift({
      emp: null,
      departmentId: emergencyDept.id,
      date: tomorrow,
      shiftType: 'Morning',
      requiredRole: 'Nurse',
      status: 'Uncovered',
      notes: 'Originally assigned to Aditi Rao (CG013); uncovered due to approved leave.',
    });
  uncoveredEmergencyShift.notes =
    'Originally assigned to Aditi Rao (CG013); uncovered due to approved leave.';

  // Scenario 7: Ensure CG021 Divya Patil had a Morning shift yesterday for exception review
  shifts = shifts.filter(
    (s) => !(s.assignedEmployeeId === divya.id && s.date === yesterday)
  );
  const divyaYesterdayShift = pushShift({
    emp: divya,
    departmentId: divya.departmentId,
    date: yesterday,
    shiftType: 'Morning',
    requiredRole: 'Nurse',
    status: 'Completed',
  });

  // Scenario 2: OPEN emergency staffing request
  const emergencyRequests: EmergencyRequest[] = [
    {
      id: 'emerg_001',
      departmentId: emergencyDept.id,
      requiredRole: 'Nurse',
      requiredSpecialty: 'Emergency Care',
      date: tomorrow,
      startTime: uncoveredEmergencyShift.startTime,
      endTime: uncoveredEmergencyShift.endTime,
      shiftId: uncoveredEmergencyShift.id,
      reason: 'Nurse on approved leave',
      status: 'Open',
      createdByEmployeeId: 'emp_CG017',
      createdAt: buildISTTimestamp(yesterday, 17, 0),
      filledByEmployeeId: null,
      filledAt: null,
      isSeeded: true,
    },
  ];

  // Past attendance history (-14 .. yesterday), mostly Verified, clearly marked isSeeded: true
  const attendanceRecords: AttendanceRecord[] = [];
  let attCounter = 1;
  for (const s of shifts) {
    if (!s.assignedEmployeeId) continue;
    if (s.date >= today) continue; // Never create live today records as seeded history
    if (s.assignedEmployeeId === divya.id && s.date === yesterday) continue; // Scenario 7 below

    // Deterministic occasional missed record (~5%)
    if (attCounter % 23 === 0) {
      attCounter += 1;
      continue;
    }

    const startDateObj = new Date(s.startTime);
    const endDateObj = new Date(s.endTime);
    const checkInIso = new Date(startDateObj.getTime() - 4 * 60000).toISOString();
    const checkOutIso = new Date(endDateObj.getTime() + 5 * 60000).toISOString();

    attendanceRecords.push({
      id: `att_seed_${String(attCounter++).padStart(4, '0')}`,
      employeeId: s.assignedEmployeeId,
      departmentId: s.departmentId,
      shiftId: s.id,
      hospitalName: HOSPITAL_NAME,
      attendancePoint: 'Main Entrance',
      action: 'Check-out',
      checkInTime: checkInIso,
      checkOutTime: checkOutIso,
      timestamp: checkOutIso,
      date: s.date,
      qrPassed: true,
      qrReason: 'Kiosk QR verified',
      gpsPassed: true,
      gpsReason: 'Within hospital geofence (32m from centre)',
      gpsDistanceMeters: 32,
      gpsAccuracyMeters: 18,
      gpsSource: 'device gps',
      status: 'Verified',
      verificationMethod: 'Seeded History',
      isSeeded: true,
    });
  }

  // Scenario 7: CG021 Divya Patil Pending Review attendance exception from yesterday (GPS outside geofence)
  const divyaFailedRecId = 'att_seed_divya_exc';
  const divyaTimestamp = buildISTTimestamp(yesterday, 7, 8);
  attendanceRecords.push({
    id: divyaFailedRecId,
    employeeId: divya.id,
    departmentId: divya.departmentId,
    shiftId: divyaYesterdayShift.id,
    hospitalName: HOSPITAL_NAME,
    attendancePoint: 'Main Entrance',
    action: 'Check-in',
    checkInTime: divyaTimestamp,
    checkOutTime: null,
    timestamp: divyaTimestamp,
    date: yesterday,
    qrPassed: true,
    qrReason: 'Kiosk QR verified',
    gpsPassed: false,
    gpsReason: 'Device GPS was 245m from hospital centre (allowed: 150m).',
    gpsDistanceMeters: 245,
    gpsAccuracyMeters: 28,
    gpsSource: 'device gps',
    status: 'Pending Review',
    verificationMethod: 'QR Scan',
    isSeeded: true,
  });

  const attendanceExceptions: AttendanceException[] = [
    {
      id: 'exc_001',
      attendanceRecordId: divyaFailedRecId,
      employeeId: divya.id,
      departmentId: divya.departmentId,
      date: yesterday,
      requestedAt: buildISTTimestamp(yesterday, 7, 10),
      reason: 'Scanned at Main Entrance kiosk while GPS momentarily drifted near ambulance bay.',
      failureSummary: 'GPS outside geofence (245m vs 150m limit)',
      qrPassed: true,
      qrReason: 'Kiosk QR verified',
      gpsPassed: false,
      gpsReason: 'Device GPS was 245m from hospital centre (allowed: 150m).',
      gpsDistanceMeters: 245,
      gpsAccuracyMeters: 28,
      gpsSource: 'device gps',
      status: 'Pending Review',
      reviewedByEmployeeId: null,
      reviewedAt: null,
      reviewComment: null,
      isSeeded: true,
    },
  ];

  // Scenario 9: One pending invitation for new.hire@example.test (Nurse, ICU)
  const icuDept = deptByName.get('ICU')!;
  const invitations: Invitation[] = [
    {
      id: 'inv_001',
      token: generateSecureToken(24),
      fullName: 'Priya Deshmukh',
      email: 'new.hire@example.test',
      role: 'Nurse',
      staffGroup: 'Nurses',
      departmentId: icuDept.id,
      specialty: 'Critical Care Nursing',
      invitedByEmployeeId: 'emp_CG033',
      createdAt: buildISTTimestamp(yesterday, 10, 0),
      expiresAt: buildISTTimestamp(addDaysIST(today, 6), 10, 0),
      usedAt: null,
      revokedAt: null,
      isSeeded: true,
    },
  ];

  // Calculate workload assessments cleanly from real shifts
  const workloadAssessments = calculateWorkloadAssessments(
    employees,
    shifts,
    settings,
    today
  );

  // Scenario 10: Notifications, self-reviews, 12 synthetic patient feedback, 5 audit entries
  const notifications: NotificationItem[] = [
    {
      id: 'notif_001',
      recipientEmployeeId: 'emp_CG017',
      tier: 'Urgent',
      title: 'Open Emergency Replacement: Emergency Nurse',
      message: `Tomorrow morning (07:00–15:00) in Emergency needs a Nurse due to Aditi Rao's approved leave.`,
      linkTo: '/emergency/emerg_001/candidates',
      read: false,
      createdAt: buildISTTimestamp(yesterday, 17, 5),
      isSeeded: true,
    },
    {
      id: 'notif_002',
      recipientEmployeeId: 'emp_CG017',
      tier: 'Important',
      title: 'Attendance Exception Waiting Review',
      message: 'Divya Patil (CG021) submitted an exception request for yesterday (GPS outside geofence).',
      linkTo: '/attendance/exceptions',
      read: false,
      createdAt: buildISTTimestamp(yesterday, 7, 11),
      isSeeded: true,
    },
    {
      id: 'notif_003',
      recipientEmployeeId: 'emp_CG017',
      tier: 'Important',
      title: 'High Workload Indicator: Nisha Menon (ICU)',
      message: 'Workload exposure reached High (62) due to consecutive days and recent night shifts. Recommend review.',
      linkTo: '/workload',
      read: false,
      createdAt: buildISTTimestamp(today, 6, 30),
      isSeeded: true,
    },
    {
      id: 'notif_004',
      recipientEmployeeId: 'emp_CG001',
      tier: 'Urgent',
      title: 'Emergency Shift Uncovered Tomorrow',
      message: 'Emergency Morning shift (07:00–15:00) tomorrow is open for Nurse coverage.',
      linkTo: '/emergency/emerg_001/candidates',
      read: false,
      createdAt: buildISTTimestamp(yesterday, 17, 6),
      isSeeded: true,
    },
    {
      id: 'notif_005',
      recipientEmployeeId: 'emp_CG033',
      tier: 'Important',
      title: 'Invitation Pending Activation',
      message: 'Invitation sent to new.hire@example.test (Nurse, ICU) is awaiting onboarding.',
      linkTo: '/invitations',
      read: false,
      createdAt: buildISTTimestamp(yesterday, 10, 5),
      isSeeded: true,
    },
    {
      id: 'notif_006',
      recipientEmployeeId: 'emp_CG002',
      tier: 'Routine',
      title: 'Weekly Roster Published',
      message: 'Your Cardiology weekly shift roster has been updated.',
      linkTo: '/shifts',
      read: false,
      createdAt: buildISTTimestamp(yesterday, 9, 0),
      isSeeded: true,
    },
    {
      id: 'notif_007',
      recipientEmployeeId: 'emp_CG019',
      tier: 'Routine',
      title: 'Shift Reminder',
      message: 'You are scheduled for Emergency Morning shift today (07:00–15:00).',
      linkTo: '/attendance',
      read: false,
      createdAt: buildISTTimestamp(today, 6, 0),
      isSeeded: true,
    },
    {
      id: 'notif_008',
      recipientEmployeeId: 'emp_CG025',
      tier: 'Routine',
      title: 'Laboratory Roster Confirmed',
      message: 'Check in via kiosk QR scanner upon arrival at Main Entrance.',
      linkTo: '/attendance',
      read: false,
      createdAt: buildISTTimestamp(today, 6, 15),
      isSeeded: true,
    },
    {
      id: 'notif_009',
      recipientEmployeeId: 'emp_CG035',
      tier: 'Routine',
      title: 'IT Operations Desk Active',
      message: 'Standard weekday shift hours (09:00–17:00) apply.',
      linkTo: '/shifts',
      read: false,
      createdAt: buildISTTimestamp(today, 8, 0),
      isSeeded: true,
    },
  ];

  const selfReviews: SelfReview[] = [
    {
      id: 'sr_001',
      employeeId: 'emp_CG002',
      rating: 5,
      comments: 'Smooth cath-lab handovers and strong nursing coordination throughout the week.',
      date: addDaysIST(today, -2),
      createdAt: buildISTTimestamp(addDaysIST(today, -2), 18, 0),
      isSeeded: true,
    },
    {
      id: 'sr_002',
      employeeId: 'emp_CG019',
      rating: 4,
      comments: 'Triage turnaround was fast during morning peak; rest intervals felt balanced.',
      date: yesterday,
      createdAt: buildISTTimestamp(yesterday, 15, 30),
      isSeeded: true,
    },
    {
      id: 'sr_003',
      employeeId: 'emp_CG025',
      rating: 4,
      comments: 'Haematology analyser calibration completed on time with zero backlog.',
      date: addDaysIST(today, -3),
      createdAt: buildISTTimestamp(addDaysIST(today, -3), 17, 15),
      isSeeded: true,
    },
    {
      id: 'sr_004',
      employeeId: 'emp_CG035',
      rating: 5,
      comments: 'Kiosk tablet connectivity and workstation patching completed across OPD.',
      date: yesterday,
      createdAt: buildISTTimestamp(yesterday, 17, 10),
      isSeeded: true,
    },
  ];

  // 12 synthetic patient feedback entries across departments (no patient names or PII)
  const feedbackSeeds: Array<{ dept: string; rating: 1 | 2 | 3 | 4 | 5; comment: string; offset: number }> = [
    { dept: 'Emergency', rating: 5, comment: 'Triage team responded within minutes and explained every step clearly.', offset: -1 },
    { dept: 'Cardiology', rating: 5, comment: 'ECG and consultation process was calm, punctual, and reassuring.', offset: -2 },
    { dept: 'Paediatrics', rating: 4, comment: 'Paediatric nurses were patient and gentle during the evening visit.', offset: -2 },
    { dept: 'ICU', rating: 5, comment: 'Family briefing schedule was structured and staff were very attentive.', offset: -3 },
    { dept: 'Radiology', rating: 4, comment: 'MRI wait time was reasonable and instructions were clear.', offset: -3 },
    { dept: 'Orthopaedics', rating: 4, comment: 'Physiotherapy follow-up instructions after discharge were helpful.', offset: -4 },
    { dept: 'General Medicine', rating: 3, comment: 'Evening ward rounds ran slightly late, though doctors answered all questions.', offset: -5 },
    { dept: 'Pharmacy', rating: 5, comment: 'Discharge medication counselling was thorough and easy to follow.', offset: -5 },
    { dept: 'Front Office', rating: 4, comment: 'Admission desk registration was orderly and polite.', offset: -6 },
    { dept: 'Laboratory', rating: 5, comment: 'Sample collection was quick and painless.', offset: -7 },
    { dept: 'Surgery', rating: 5, comment: 'Pre-operative checklist and recovery nursing team inspired confidence.', offset: -8 },
    { dept: 'Neurology', rating: 4, comment: 'Consultation and diagnostic follow-up were well coordinated.', offset: -9 },
  ];

  const patientFeedback: PatientFeedback[] = feedbackSeeds.map((fb, idx) => ({
    id: `pf_${String(idx + 1).padStart(3, '0')}`,
    departmentId: deptByName.get(fb.dept)!.id,
    rating: fb.rating,
    comment: fb.comment,
    date: addDaysIST(today, fb.offset),
    createdAt: buildISTTimestamp(addDaysIST(today, fb.offset), 16, 0),
    isSeeded: true,
  }));

  const auditLogs: AuditLogEntry[] = [
    {
      id: 'audit_001',
      actorEmployeeId: 'emp_CG033',
      actorName: 'Anil Patil',
      actorRole: 'Hospital Admin',
      action: 'INVITATION_CREATED',
      entityType: 'Invitation',
      entityId: 'inv_001',
      summary: 'Created onboarding invitation for Priya Deshmukh (new.hire@example.test, Nurse, ICU).',
      timestamp: buildISTTimestamp(yesterday, 10, 0),
      isSeeded: true,
    },
    {
      id: 'audit_002',
      actorEmployeeId: 'emp_CG017',
      actorName: 'Pooja Iyer',
      actorRole: 'Duty Manager',
      action: 'LEAVE_APPROVED',
      entityType: 'LeaveRequest',
      entityId: 'leave_001',
      summary: 'Approved planned leave for Aditi Rao (CG013) for tomorrow; left Emergency morning shift open.',
      timestamp: buildISTTimestamp(addDaysIST(today, -3), 14, 10),
      isSeeded: true,
    },
    {
      id: 'audit_003',
      actorEmployeeId: 'emp_CG017',
      actorName: 'Pooja Iyer',
      actorRole: 'Duty Manager',
      action: 'EMERGENCY_REQUEST_CREATED',
      entityType: 'EmergencyRequest',
      entityId: 'emerg_001',
      summary: 'Opened emergency Nurse coverage request for Emergency tomorrow morning (07:00–15:00).',
      timestamp: buildISTTimestamp(yesterday, 17, 0),
      isSeeded: true,
    },
    {
      id: 'audit_004',
      actorEmployeeId: 'emp_CG033',
      actorName: 'Anil Patil',
      actorRole: 'Hospital Admin',
      action: 'SYSTEM_SEEDED',
      entityType: 'System',
      entityId: 'seed_v1',
      summary: 'Initialised CareGrid City Hospital prototype dataset (40 staff, 20 departments, fictional records).',
      timestamp: buildISTTimestamp(addDaysIST(today, -14), 8, 0),
      isSeeded: true,
    },
  ];

  return {
    version: 1,
    settings,
    departments,
    employees,
    invitations,
    shifts,
    qrSessions: [],
    attendanceRecords,
    attendanceExceptions,
    leaveRequests,
    workloadAssessments,
    emergencyRequests,
    notifications,
    auditLogs,
    selfReviews,
    patientFeedback,
  };
}
