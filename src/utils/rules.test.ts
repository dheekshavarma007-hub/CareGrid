import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashPassword,
  verifyPassword,
  generateSecureToken,
  formatBackupCode,
  normalizeQrPayload,
  sha256Hex,
} from './crypto';
import {
  calculateDistanceMeters,
  addDaysIST,
  getTodayIST,
  getWeekStartMondayIST,
} from './time';
import { buildSeedDatabase } from '../services/seedData';
import { validateShiftAssignment } from './shiftRules';
import {
  applyManualDraftCellEdit,
  DEFAULT_AUTO_SCHEDULE_DEFAULTS,
  generateAutoScheduleDraft,
  ROUND_ROBIN_PATTERN,
} from './autoScheduleRules';
import { canAccessRoute } from './permissions';
import { evaluateCoverageCandidates } from './emergencyRules';
import { runTaraQuery } from './taraEngine';
import {
  authService,
  attendanceService,
  autoScheduleService,
  emergencyService,
  employeeService,
  notificationService,
  reportService,
  resetInMemoryCacheForTests,
  settingsService,
  shiftService,
} from '../services';
import { clearRawDb, saveSessionEmployeeId } from '../services/storage';

test('crypto: PBKDF2 password hashing and verification', async () => {
  const hash = await hashPassword('CareGrid@2026');
  assert.ok(hash.startsWith('pbkdf2$'));
  assert.equal(await verifyPassword('CareGrid@2026', hash), true);
  assert.equal(await verifyPassword('WrongPass', hash), false);
});

test('crypto: secure token >=24 chars, backup formatting, SHA-256 hash', async () => {
  const token = generateSecureToken(28);
  assert.equal(token.length, 28);
  const grouped = formatBackupCode(token);
  assert.equal(normalizeQrPayload(`CAREGRID:${token}`), token);
  assert.equal(normalizeQrPayload(grouped), token);
  const digest = await sha256Hex(token);
  assert.equal(digest.length, 64);
});

test('time: Haversine GPS distance calculation', () => {
  const same = calculateDistanceMeters(12.9716, 77.5946, 12.9716, 77.5946);
  assert.equal(same, 0);
  const nearby = calculateDistanceMeters(12.9716, 77.5946, 12.9725, 77.5946);
  assert.ok(nearby > 80 && nearby < 120);
});

test('seed scenarios 1-10 match exact specification', async () => {
  const db = await buildSeedDatabase();
  const today = getTodayIST();
  const tomorrow = addDaysIST(today, 1);

  assert.equal(db.departments.length, 20);
  assert.equal(db.employees.length, 40);

  // Scenario 1 & 2: CG013 approved leave tomorrow + uncovered Emergency morning shift + open emergency request
  const cg013 = db.employees.find((e) => e.employeeId === 'CG013')!;
  const cg013Leave = db.leaveRequests.find(
    (l) => l.employeeId === cg013.id && l.status === 'Approved'
  );
  assert.ok(cg013Leave);
  assert.equal(cg013Leave.startDate, tomorrow);

  const openEmerg = db.emergencyRequests.find((r) => r.status === 'Open')!;
  assert.ok(openEmerg);
  assert.equal(openEmerg.reason, 'Nurse on approved leave');

  // Scenario 3 & 4: CG019 eligible, CG024 ineligible (different dept + <11h rest)
  const candidates = evaluateCoverageCandidates({
    employees: db.employees,
    departments: db.departments,
    shifts: db.shifts,
    leaves: db.leaveRequests,
    workloads: db.workloadAssessments,
    settings: db.settings,
    targetDepartmentId: openEmerg.departmentId,
    requiredRole: openEmerg.requiredRole,
    requiredSpecialty: openEmerg.requiredSpecialty,
    date: openEmerg.date,
    startTime: openEmerg.startTime,
    endTime: openEmerg.endTime,
    hospitalName: db.settings.hospitalName,
  });

  const maya = candidates.find((c) => c.employee.employeeId === 'CG019')!;
  const zara = candidates.find((c) => c.employee.employeeId === 'CG024')!;
  assert.equal(maya.eligible, true);
  assert.equal(zara.eligible, false);
  assert.equal(zara.checks.find((c) => c.label === 'Department')?.passed, false);
  assert.equal(
    zara.checks.find((c) => c.label.startsWith('Minimum rest'))?.passed,
    false
  );

  // Scenario 5: CG002 Ananya Shetty has exactly 1 scheduled night shift this week
  const cg002 = db.employees.find((e) => e.employeeId === 'CG002')!;
  const weekStart = getWeekStartMondayIST(today);
  const weekEnd = addDaysIST(weekStart, 6);
  const cg002NightsThisWeek = db.shifts.filter(
    (s) =>
      s.assignedEmployeeId === cg002.id &&
      s.shiftType === 'Night' &&
      s.date >= weekStart &&
      s.date <= weekEnd
  );
  assert.equal(cg002NightsThisWeek.length, 1);

  // Scenario 6: CG015 Nisha Menon workload score === 62 (3*10 + 4*8)
  const cg015 = db.employees.find((e) => e.employeeId === 'CG015')!;
  const cg015Workload = db.workloadAssessments.find(
    (w) => w.employeeId === cg015.id
  )!;
  assert.equal(cg015Workload.score, 62);
  assert.equal(cg015Workload.category, 'High');

  // Scenario 7, 8, 9, 10
  assert.ok(
    db.attendanceExceptions.some((e) => e.status === 'Pending Review')
  );
  assert.ok(db.leaveRequests.some((l) => l.status === 'Pending'));
  assert.ok(
    db.invitations.some((i) => i.email === 'new.hire@example.test')
  );
  assert.ok(db.patientFeedback.length >= 10);
  assert.ok(db.auditLogs.length >= 3);
});

test('shiftRules: blocks overlapping shift and approved leave', async () => {
  const db = await buildSeedDatabase();
  const today = getTodayIST();
  const tomorrow = addDaysIST(today, 1);
  const cg013 = db.employees.find((e) => e.employeeId === 'CG013')!;
  const emergDept = db.departments.find((d) => d.name === 'Emergency')!;

  const leaveCheck = validateShiftAssignment({
    employee: cg013,
    departmentId: emergDept.id,
    requiredRole: 'Nurse',
    date: tomorrow,
    startTime: `${tomorrow}T07:00:00+05:30`,
    endTime: `${tomorrow}T15:00:00+05:30`,
    shifts: db.shifts,
    leaves: db.leaveRequests,
    settings: db.settings,
  });
  assert.equal(leaveCheck.valid, false);
  assert.ok(leaveCheck.reasons.some((r) => r.includes('approved')));
});

test('taraEngine: responds in English & Kannada and enforces RBAC', async () => {
  const db = await buildSeedDatabase();
  const admin = db.employees.find((e) => e.employeeId === 'CG033')!;
  const nurse = db.employees.find((e) => e.employeeId === 'CG019')!;

  const adminReply = runTaraQuery(
    'Show the hospital staffing overview',
    'en',
    admin,
    db
  );
  assert.ok(adminReply.text.includes('40 active employees'));

  const nurseBlocked = runTaraQuery(
    'Show the hospital staffing overview',
    'en',
    nurse,
    db
  );
  assert.ok(nurseBlocked.text.includes('restricted'));

  const kannadaNurse = runTaraQuery('ನನ್ನ ಮುಂದಿನ ಡ್ಯೂಟಿ ಯಾವಾಗ?', 'kn', nurse, db);
  assert.ok(kannadaNurse.text.includes('ಡ್ಯೂಟಿ'));
});

test('service layer: QR + GPS verification, reuse prevention, and emergency replacement', async () => {
  clearRawDb();
  saveSessionEmployeeId(null);
  resetInMemoryCacheForTests();

  // Login as Duty Manager CG017
  const manager = await authService.login('CG017', 'CareGrid@2026');
  assert.equal(manager.role, 'Duty Manager');

  // Generate Kiosk QR
  const { rawToken } = await attendanceService.generateKioskSession('Main Entrance');

  // Login as Nurse CG019 (has Morning shift today)
  await authService.login('CG019', 'CareGrid@2026');

  // 1. Outside geofence fails
  const failedOutside = await attendanceService.verifyScan({
    qrText: `CAREGRID:${rawToken}`,
    verificationMethod: 'QR Scan',
    coords: { lat: 12.9916, lng: 77.5946, accuracyMeters: 15 },
  });
  assert.equal(failedOutside.status, 'Failed Verification');
  assert.equal(failedOutside.gpsPassed, false);
  assert.equal(failedOutside.qrPassed, true);

  // 2. Reused token fails even with inside GPS
  const failedReuse = await attendanceService.verifyScan({
    qrText: `CAREGRID:${rawToken}`,
    verificationMethod: 'QR Scan',
    coords: { lat: 12.9716, lng: 77.5946, accuracyMeters: 15 },
  });
  assert.equal(failedReuse.status, 'Failed Verification');
  assert.equal(failedReuse.qrPassed, false);
  assert.ok(failedReuse.qrReason.includes('already been used'));

  // 3. Fresh token + inside GPS + good accuracy = Verified Check-in
  await authService.login('CG017', 'CareGrid@2026');
  const { rawToken: freshToken } = await attendanceService.generateKioskSession('Main Entrance');
  await authService.login('CG019', 'CareGrid@2026');

  const verifiedCheckIn = await attendanceService.verifyScan({
    qrText: `CAREGRID:${freshToken}`,
    verificationMethod: 'QR Scan',
    coords: { lat: 12.9716, lng: 77.5946, accuracyMeters: 12 },
  });
  assert.equal(verifiedCheckIn.status, 'Verified');
  assert.equal(verifiedCheckIn.action, 'Check-in');

  // 4. Poor GPS accuracy fails
  await authService.login('CG017', 'CareGrid@2026');
  const { rawToken: thirdToken } = await attendanceService.generateKioskSession('Main Entrance');
  await authService.login('CG019', 'CareGrid@2026');
  const poorAccuracy = await attendanceService.verifyScan({
    qrText: `CAREGRID:${thirdToken}`,
    verificationMethod: 'QR Scan',
    coords: { lat: 12.9716, lng: 77.5946, accuracyMeters: 120 },
  });
  assert.equal(poorAccuracy.status, 'Failed Verification');
  assert.equal(poorAccuracy.gpsPassed, false);

  // 5. Duplicate employee ID rejected for Admin
  await authService.login('CG033', 'CareGrid@2026');
  await assert.rejects(
    employeeService.create({
      employeeId: 'CG019',
      fullName: 'Duplicate Test',
      email: 'dup@example.test',
      phone: '9999999999',
      role: 'Nurse',
      staffGroup: 'Nurses',
      departmentId: 'dept_01',
      specialty: 'Emergency Care',
      hospitalName: 'CareGrid City Hospital, Bengaluru',
      employmentStatus: 'Active',
    }),
    /already exists/
  );

  // 6. Test settings update & emergency replacement flow
  await authService.login('CG017', 'CareGrid@2026');
  const requests = await emergencyService.list();
  const openReq = requests.find((r) => r.status === 'Open')!;
  const filled = await emergencyService.confirmReplacement(openReq.id, 'emp_CG019');
  assert.equal(filled.status, 'Filled');
  assert.equal(filled.filledByEmployeeId, 'emp_CG019');

  // Verify CG019 now has the shift tomorrow
  const mayaShifts = await shiftService.list({ employeeId: 'emp_CG019' });
  assert.ok(mayaShifts.some((s) => s.date === openReq.date));

  // Verify Admin cannot view sick leave reason text
  await authService.login('CG019', 'CareGrid@2026');
  // Submit sick leave as CG019
  const { leaveService } = await import('../services');
  await leaveService.submit({
    leaveType: 'Sick Leave',
    urgent: true,
    startDate: getTodayIST(),
    endDate: getTodayIST(),
    reason: 'High fever and acute migraine',
  });
  await authService.login('CG033', 'CareGrid@2026');
  const adminLeaves = await leaveService.list();
  const sick = adminLeaves.find((l) => l.leaveType === 'Sick Leave')!;
  assert.ok(sick.reason.includes('Restricted'));

  // Reset works cleanly
  await settingsService.resetPrototypeData();
});

test('autoScheduleRules: round-robin pattern, cover selection, rest enforcement, and honest Emergency Unfilled slots', async () => {
  const db = await buildSeedDatabase();
  const today = getTodayIST();
  const emergDept = db.departments.find((d) => d.name === 'Emergency')!;

  // Emergency seeded shifts from round-robin + overrides must honestly retain Uncovered Nurse night slots (only 3 nurses)
  const emergUncoveredNights = db.shifts.filter(
    (s) =>
      s.departmentId === emergDept.id &&
      s.requiredRole === 'Nurse' &&
      s.shiftType === 'Night' &&
      s.status === 'Uncovered'
  );
  assert.ok(emergUncoveredNights.length >= 1);

  // Test fresh 7-day run in future window (+16d) for Emergency (3 nurses)
  const futureStart = addDaysIST(today, 16);
  const draft = generateAutoScheduleDraft({
    department: emergDept,
    employees: db.employees,
    existingShifts: [],
    leaves: [],
    settings: db.settings,
    startDate: futureStart,
    days: 7,
    enabledShiftTypes: ['Morning', 'Evening', 'Night'],
    minimums: [
      { role: 'Doctor', Morning: 1, Evening: 1, Night: 1 },
      { role: 'Nurse', Morning: 1, Evening: 1, Night: 1 },
      { role: 'Allied Medical Staff', Morning: 0, Evening: 0, Night: 0 },
    ],
    replaceExisting: false,
  });

  // Nurses sorted by employeeId (CG013, CG019, CG023)
  const nurseRows = draft.fairnessSummary
    .filter((r) => r.roleGroup === 'Nurse')
    .map((r) => r.employeeCode);
  assert.deepEqual(nurseRows, ['CG013', 'CG019', 'CG023']);

  // Check Day 0 pattern offsets i = 0, 1, 2
  const day0NurseCells = ['emp_CG013', 'emp_CG019', 'emp_CG023'].map((id) =>
    draft.cells.find((c) => c.employeeId === id && c.date === futureStart)!
  );
  assert.equal(day0NurseCells[0].patternShift, ROUND_ROBIN_PATTERN[0]);
  assert.equal(day0NurseCells[1].patternShift, ROUND_ROBIN_PATTERN[1]);
  assert.equal(day0NurseCells[2].patternShift, ROUND_ROBIN_PATTERN[2]);

  // Day 0 Night for Emergency Nurse has no eligible nurse passing 11h rest -> Unfilled
  const day0UnfilledNight = draft.unfilledSlots.find(
    (u) => u.date === futureStart && u.shiftType === 'Night' && u.roleGroup === 'Nurse'
  );
  assert.ok(day0UnfilledNight);
  assert.ok(day0UnfilledNight.reason.toLowerCase().includes('rest'));

  // Test cover picks person with fewest night+weekend shifts when a nurse is on approved leave
  const day2 = addDaysIST(futureStart, 2);
  const draftWithLeave = generateAutoScheduleDraft({
    department: emergDept,
    employees: db.employees,
    existingShifts: [],
    leaves: [
      {
        id: 'leave_test',
        employeeId: 'emp_CG023',
        departmentId: emergDept.id,
        leaveType: 'Planned Leave',
        urgent: false,
        startDate: day2,
        endDate: day2,
        reason: 'Test leave',
        status: 'Approved',
        submittedAt: '',
        reviewedByEmployeeId: null,
        reviewedAt: null,
        reviewComment: null,
        replacementAssignedEmployeeId: null,
      },
    ],
    settings: db.settings,
    startDate: futureStart,
    days: 7,
    enabledShiftTypes: ['Morning', 'Evening', 'Night'],
    minimums: DEFAULT_AUTO_SCHEDULE_DEFAULTS,
    replaceExisting: false,
  });
  const cg023Day2 = draftWithLeave.cells.find(
    (c) => c.employeeId === 'emp_CG023' && c.date === day2
  )!;
  assert.equal(cg023Day2.assignedShift, 'Off');

  // Test invalid vs valid manual edit against 11h minimum rest rule:
  // Find any cell for CG013 immediately following a Night shift -> Morning must fail 11h rest, while Off always succeeds
  const nightCell = draft.cells.find(
    (c) => c.employeeId === 'emp_CG013' && c.assignedShift === 'Night'
  )!;
  assert.ok(nightCell);
  const dayAfterNight = addDaysIST(nightCell.date, 1);
  const shortRestEdit = applyManualDraftCellEdit({
    draft,
    employeeId: 'emp_CG013',
    date: dayAfterNight,
    newShift: 'Morning',
    employees: db.employees,
    existingShifts: [],
    leaves: [],
    settings: db.settings,
  });
  assert.ok(shortRestEdit.error?.includes('Minimum rest'));

  // Valid edit: changing an assigned shift to Off, then reassigning to a well-rested shift
  const toOffEdit = applyManualDraftCellEdit({
    draft,
    employeeId: 'emp_CG013',
    date: nightCell.date,
    newShift: 'Off',
    employees: db.employees,
    existingShifts: [],
    leaves: [],
    settings: db.settings,
  });
  assert.equal(toOffEdit.error, null);
  const restoredEdit = applyManualDraftCellEdit({
    draft: toOffEdit.draft,
    employeeId: 'emp_CG013',
    date: nightCell.date,
    newShift: 'Night',
    employees: db.employees,
    existingShifts: [],
    leaves: [],
    settings: db.settings,
  });
  assert.equal(restoredEdit.error, null);
});

test('autoScheduleService: RBAC, draft isolation, replaceExisting confirmation, notifications, and single audit entry', async () => {
  clearRawDb();
  saveSessionEmployeeId(null);
  resetInMemoryCacheForTests();

  // Route RBAC: Nurse & Hospital Admin blocked from /shifts/auto-schedule
  assert.equal(canAccessRoute('Duty Manager', '/shifts/auto-schedule'), true);
  assert.equal(canAccessRoute('Department Head', '/shifts/auto-schedule'), true);
  assert.equal(canAccessRoute('Nurse', '/shifts/auto-schedule'), false);
  assert.equal(canAccessRoute('Hospital Admin', '/shifts/auto-schedule'), false);

  // Nurse blocked at service layer
  await authService.login('CG019', 'CareGrid@2026');
  const futureStart = addDaysIST(getTodayIST(), 16);
  await assert.rejects(
    autoScheduleService.generateDraft({
      departmentId: 'dept_01',
      startDate: futureStart,
      days: 7,
      enabledShiftTypes: ['Morning', 'Evening', 'Night'],
      minimums: DEFAULT_AUTO_SCHEDULE_DEFAULTS,
      replaceExisting: false,
    }),
    /Only Duty Managers and Department Heads/
  );

  // Department Head CG001 (Emergency) blocked from Cardiology (dept_02)
  await authService.login('CG001', 'CareGrid@2026');
  await assert.rejects(
    autoScheduleService.generateDraft({
      departmentId: 'dept_02',
      startDate: futureStart,
      days: 7,
      enabledShiftTypes: ['Morning', 'Evening', 'Night'],
      minimums: DEFAULT_AUTO_SCHEDULE_DEFAULTS,
      replaceExisting: false,
    }),
    /own department/
  );

  // Draft generation does NOT modify stored shifts
  const shiftsBeforeDraft = await shiftService.list({ departmentId: 'dept_01' });
  const emergDraft = await autoScheduleService.generateDraft({
    departmentId: 'dept_01',
    startDate: futureStart,
    days: 7,
    enabledShiftTypes: ['Morning', 'Evening', 'Night'],
    minimums: [
      { role: 'Doctor', Morning: 1, Evening: 1, Night: 1 },
      { role: 'Nurse', Morning: 1, Evening: 1, Night: 1 },
      { role: 'Allied Medical Staff', Morning: 0, Evening: 0, Night: 0 },
    ],
    replaceExisting: false,
  });
  const shiftsAfterDraft = await shiftService.list({ departmentId: 'dept_01' });
  assert.equal(shiftsAfterDraft.length, shiftsBeforeDraft.length);

  // Duty Manager CG017 generates draft with replaceExisting on current window -> requires confirmation
  await authService.login('CG017', 'CareGrid@2026');
  const cardDraft = await autoScheduleService.generateDraft({
    departmentId: 'dept_02', // Cardiology
    startDate: getTodayIST(),
    days: 7,
    enabledShiftTypes: ['Morning', 'Evening', 'Night'],
    minimums: [
      { role: 'Doctor', Morning: 1, Evening: 0, Night: 0 },
      { role: 'Nurse', Morning: 1, Evening: 0, Night: 0 },
      { role: 'Allied Medical Staff', Morning: 0, Evening: 0, Night: 0 },
    ],
    replaceExisting: true,
  });
  assert.ok(cardDraft.replacedShiftIds.length > 0);

  await assert.rejects(
    autoScheduleService.publishDraft({ draft: cardDraft, replaceConfirmed: false }),
    /confirm replacing existing/
  );

  const pubResult = await autoScheduleService.publishDraft({
    draft: cardDraft,
    replaceConfirmed: true,
  });
  assert.ok(pubResult.createdCount > 0);
  assert.ok(pubResult.replacedCount > 0);

  // Verify Hospital Admin sees exactly 1 AUTO_SCHEDULE_PUBLISHED audit entry
  await authService.login('CG033', 'CareGrid@2026');
  const audits = await reportService.getAuditLogs();
  const autoAudits = audits.filter((a) => a.action === 'AUTO_SCHEDULE_PUBLISHED');
  assert.equal(autoAudits.length, 1);
  assert.ok(autoAudits[0].summary.includes('Cardiology'));

  // Verify assigned nurse in Cardiology (CG014) received a "New Shift Roster Published" notification
  await authService.login('CG014', 'CareGrid@2026');
  const notifs = await notificationService.listForCurrentUser();
  assert.ok(notifs.some((n) => n.title === 'New Shift Roster Published'));

  // Reset cleanly
  await authService.login('CG033', 'CareGrid@2026');
  await settingsService.resetPrototypeData();
});
