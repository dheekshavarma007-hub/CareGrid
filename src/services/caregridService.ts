import type {
  AttendanceException,
  AttendanceRecord,
  AuditLogEntry,
  AutoScheduleDraft,
  AutoScheduleRoleMinimum,
  CareGridDatabase,
  CoverageCandidate,
  Department,
  EmergencyRequest,
  Employee,
  Invitation,
  InvitationStatus,
  LeaveRequest,
  LeaveType,
  NotificationItem,
  NotificationTier,
  PatientFeedback,
  QrSession,
  Role,
  RosterShiftType,
  SelfReview,
  Shift,
  ShiftType,
  StaffGroup,
  SystemSettings,
  WorkloadAssessment,
} from '../types/caregrid';
import {
  generateSecureToken,
  hashPassword,
  normalizeQrPayload,
  sha256Hex,
  verifyPassword,
} from '../utils/crypto';
import { evaluateCoverageCandidates } from '../utils/emergencyRules';
import {
  canAccessKioskQR,
  canEditDepartments,
  canEditHospitalSettings,
  canManageEmergency,
  canManageEmployees,
  canManageInvitations,
  canManageShifts,
  canResolveExceptions,
  canReviewLeave,
  canViewAuditLog,
  canViewDirectory,
  canViewPatientFeedback,
  canViewReports,
  canViewSickLeaveReason,
  canViewWorkload,
  isManagerRole,
} from '../utils/permissions';
import {
  applyManualDraftCellEdit,
  buildDraftBaselineShifts,
  DEFAULT_AUTO_SCHEDULE_DEFAULTS,
  generateAutoScheduleDraft,
  getRosterShiftBounds,
} from '../utils/autoScheduleRules';
import { validateShiftAssignment } from '../utils/shiftRules';
import { runTaraQuery, type TaraReply } from '../utils/taraEngine';
import {
  addDaysIST,
  calculateDistanceMeters,
  enumerateDates,
  getISTDateString,
  getShiftBounds,
  getTodayIST,
} from '../utils/time';
import { calculateWorkloadAssessments } from '../utils/workloadRules';
import { buildSeedDatabase } from './seedData';
import {
  clearRawDb,
  loadRawDb,
  loadSessionEmployeeId,
  saveRawDb,
  saveSessionEmployeeId,
} from './storage';

let dbCache: CareGridDatabase | null = null;
let initPromise: Promise<CareGridDatabase> | null = null;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

async function ensureDb(): Promise<CareGridDatabase> {
  if (dbCache) return dbCache;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const raw = loadRawDb();
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as CareGridDatabase;
        if (parsed && parsed.employees && parsed.departments) {
          if (parsed.settings && !Array.isArray(parsed.settings.autoScheduleDefaults)) {
            parsed.settings.autoScheduleDefaults = DEFAULT_AUTO_SCHEDULE_DEFAULTS.map(
              (d) => ({ ...d })
            );
          }
          dbCache = parsed;
          return dbCache;
        }
      } catch {
        // Fallback to clean seed if corrupted
      }
    }
    const seeded = await buildSeedDatabase();
    dbCache = seeded;
    saveRawDb(JSON.stringify(seeded));
    return seeded;
  })();

  try {
    return await initPromise;
  } finally {
    initPromise = null;
  }
}

function persistDb(db: CareGridDatabase): void {
  dbCache = db;
  saveRawDb(JSON.stringify(db));
}

async function requireSignedInUser(db: CareGridDatabase): Promise<Employee> {
  const sessionId = loadSessionEmployeeId();
  if (!sessionId) {
    throw new Error('Authentication required. Please sign in.');
  }
  const user = db.employees.find((e) => e.id === sessionId);
  if (!user) {
    saveSessionEmployeeId(null);
    throw new Error('Session expired. Please sign in again.');
  }
  if (user.employmentStatus !== 'Active' || user.accountStatus !== 'Active') {
    saveSessionEmployeeId(null);
    throw new Error('Your account is inactive or disabled.');
  }
  return user;
}

function appendAudit(
  db: CareGridDatabase,
  actor: Employee,
  action: string,
  entityType: string,
  entityId: string,
  summary: string,
  details?: string
): void {
  const entry: AuditLogEntry = {
    id: `audit_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    actorEmployeeId: actor.id,
    actorName: actor.fullName,
    actorRole: actor.role,
    action,
    entityType,
    entityId,
    summary,
    details,
    timestamp: new Date().toISOString(),
  };
  db.auditLogs.unshift(entry);
}

function pushNotification(
  db: CareGridDatabase,
  recipientEmployeeId: string,
  tier: NotificationTier,
  title: string,
  message: string,
  linkTo: string
): void {
  const item: NotificationItem = {
    id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    recipientEmployeeId,
    tier,
    title,
    message,
    linkTo,
    read: false,
    createdAt: new Date().toISOString(),
  };
  db.notifications.unshift(item);
}

function notifyManagers(
  db: CareGridDatabase,
  departmentId: string,
  tier: NotificationTier,
  title: string,
  message: string,
  linkTo: string,
  includeHospitalAdmin = false
): void {
  const recipients = db.employees.filter(
    (e) =>
      e.employmentStatus === 'Active' &&
      e.accountStatus === 'Active' &&
      (e.role === 'Duty Manager' ||
        (e.role === 'Department Head' && e.departmentId === departmentId) ||
        (includeHospitalAdmin && e.role === 'Hospital Admin'))
  );
  for (const r of recipients) {
    pushNotification(db, r.id, tier, title, message, linkTo);
  }
}

function recalculateWorkloadsAndNotify(db: CareGridDatabase): void {
  const prevMap = new Map(
    db.workloadAssessments.map((w) => [w.employeeId, w.category])
  );
  const next = calculateWorkloadAssessments(
    db.employees,
    db.shifts,
    db.settings,
    getTodayIST()
  );
  db.workloadAssessments = next;

  const empMap = new Map(db.employees.map((e) => [e.id, e]));
  for (const item of next) {
    const prevCat = prevMap.get(item.employeeId);
    if (
      (item.category === 'High' || item.category === 'Watch') &&
      prevCat !== item.category
    ) {
      const emp = empMap.get(item.employeeId);
      if (emp) {
        notifyManagers(
          db,
          emp.departmentId,
          'Important',
          `Workload ${item.category}: ${emp.fullName}`,
          `${emp.fullName} (${emp.employeeId}) moved to ${item.category} workload exposure (score ${item.score}). Recommend review.`,
          '/workload'
        );
      }
    }
  }
}

function sanitizeEmployeeForClient(emp: Employee): Employee {
  return {
    ...emp,
    passwordHash: '[PROTECTED]',
  };
}

export function getInvitationStatus(inv: Invitation): InvitationStatus {
  if (inv.revokedAt) return 'Revoked';
  if (inv.usedAt) return 'Used';
  if (new Date(inv.expiresAt).getTime() < Date.now()) return 'Expired';
  return 'Pending';
}

export const authService = {
  async getCurrentSession(): Promise<Employee | null> {
    const db = await ensureDb();
    const sessionId = loadSessionEmployeeId();
    if (!sessionId) return null;
    const emp = db.employees.find((e) => e.id === sessionId);
    if (!emp || emp.employmentStatus !== 'Active' || emp.accountStatus !== 'Active') {
      saveSessionEmployeeId(null);
      return null;
    }
    return clone(sanitizeEmployeeForClient(emp));
  },

  async login(identifier: string, password: string): Promise<Employee> {
    const db = await ensureDb();
    const cleanId = identifier.trim().toLowerCase();
    if (!cleanId || !password) {
      throw new Error('Please enter both your email or employee ID and password.');
    }

    const user = db.employees.find(
      (e) =>
        e.email.toLowerCase() === cleanId ||
        e.employeeId.toLowerCase() === cleanId
    );
    if (!user) {
      throw new Error('Invalid email/employee ID or password.');
    }
    if (user.employmentStatus !== 'Active' || user.accountStatus !== 'Active') {
      throw new Error('This account is inactive or disabled. Contact Hospital Admin.');
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      throw new Error('Invalid email/employee ID or password.');
    }

    saveSessionEmployeeId(user.id);
    return clone(sanitizeEmployeeForClient(user));
  },

  async logout(): Promise<void> {
    saveSessionEmployeeId(null);
  },

  async changePassword(
    currentPassword: string,
    newPassword: string
  ): Promise<void> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);

    const valid = await verifyPassword(currentPassword, user.passwordHash);
    if (!valid) {
      throw new Error('Current password is incorrect.');
    }
    if (newPassword.length < 8) {
      throw new Error('New password must be at least 8 characters long.');
    }

    user.passwordHash = await hashPassword(newPassword);
    user.updatedAt = new Date().toISOString();
    appendAudit(
      db,
      user,
      'PASSWORD_CHANGED',
      'Employee',
      user.id,
      `${user.fullName} (${user.employeeId}) updated their account password.`
    );
    persistDb(db);
  },

  async getInvitationByToken(token: string): Promise<{
    invitation: Invitation;
    status: InvitationStatus;
    departmentName: string;
    hospitalName: string;
  }> {
    const db = await ensureDb();
    const inv = db.invitations.find((i) => i.token === token.trim());
    if (!inv) {
      throw new Error('Invitation link is invalid or not found.');
    }
    const dept = db.departments.find((d) => d.id === inv.departmentId);
    return {
      invitation: clone(inv),
      status: getInvitationStatus(inv),
      departmentName: dept?.name ?? 'Department',
      hospitalName: db.settings.hospitalName,
    };
  },

  async acceptInvitation(params: {
    token: string;
    fullName: string;
    phone: string;
    password: string;
  }): Promise<Employee> {
    const db = await ensureDb();
    const inv = db.invitations.find((i) => i.token === params.token.trim());
    if (!inv) {
      throw new Error('Invitation not found.');
    }
    const status = getInvitationStatus(inv);
    if (status !== 'Pending') {
      throw new Error(`This invitation is ${status.toLowerCase()} and cannot be used.`);
    }
    if (!params.fullName.trim()) {
      throw new Error('Full name is required.');
    }
    if (params.password.length < 8) {
      throw new Error('Password must be at least 8 characters.');
    }
    if (
      db.employees.some(
        (e) => e.email.toLowerCase() === inv.email.toLowerCase()
      )
    ) {
      throw new Error('An employee with this email already exists.');
    }

    const maxNum = db.employees.reduce((max, e) => {
      const parsed = parseInt(e.employeeId.replace(/\D/g, ''), 10);
      return Number.isNaN(parsed) ? max : Math.max(max, parsed);
    }, 40);
    const nextCode = `CG${String(maxNum + 1).padStart(3, '0')}`;
    const nowIso = new Date().toISOString();

    const newEmployee: Employee = {
      id: `emp_${nextCode}`,
      employeeId: nextCode,
      fullName: params.fullName.trim(),
      email: inv.email.toLowerCase(),
      phone: params.phone.trim() || '+91 98450 00000',
      role: inv.role,
      staffGroup: inv.staffGroup,
      departmentId: inv.departmentId,
      specialty: inv.specialty || 'General Practice',
      hospitalName: db.settings.hospitalName,
      employmentStatus: 'Active',
      accountStatus: 'Active',
      passwordHash: await hashPassword(params.password),
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    db.employees.push(newEmployee);
    inv.usedAt = nowIso;
    recalculateWorkloadsAndNotify(db);
    appendAudit(
      db,
      newEmployee,
      'INVITATION_ACCEPTED',
      'Invitation',
      inv.id,
      `${newEmployee.fullName} (${newEmployee.employeeId}) accepted invitation and activated account.`
    );
    notifyManagers(
      db,
      newEmployee.departmentId,
      'Important',
      'New Staff Account Activated',
      `${newEmployee.fullName} (${newEmployee.employeeId}, ${newEmployee.role}) activated their account.`,
      `/employees/${newEmployee.id}`,
      true
    );
    persistDb(db);
    saveSessionEmployeeId(newEmployee.id);
    return clone(sanitizeEmployeeForClient(newEmployee));
  },
};

export const employeeService = {
  async list(): Promise<Employee[]> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);

    if (canViewDirectory(user.role)) {
      if (user.role === 'Department Head') {
        return clone(
          db.employees
            .filter((e) => e.departmentId === user.departmentId)
            .map(sanitizeEmployeeForClient)
        );
      }
      return clone(db.employees.map(sanitizeEmployeeForClient));
    }

    // Staff roles only see basic name/id/dept lookup or own profile? Keep minimal non-sensitive list or own
    return clone(
      db.employees
        .filter((e) => e.id === user.id)
        .map(sanitizeEmployeeForClient)
    );
  },

  async listAllNamesForDisplay(): Promise<
    Array<{ id: string; employeeId: string; fullName: string; role: Role; departmentId: string }>
  > {
    const db = await ensureDb();
    await requireSignedInUser(db);
    return db.employees.map((e) => ({
      id: e.id,
      employeeId: e.employeeId,
      fullName: e.fullName,
      role: e.role,
      departmentId: e.departmentId,
    }));
  },

  async getById(id: string): Promise<Employee> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);
    const target = db.employees.find((e) => e.id === id);
    if (!target) throw new Error('Employee not found.');

    if (
      user.id !== target.id &&
      !canViewDirectory(user.role)
    ) {
      throw new Error('Unauthorised to view this employee profile.');
    }
    if (
      user.role === 'Department Head' &&
      target.departmentId !== user.departmentId
    ) {
      throw new Error('Department Heads can only view staff in their own department.');
    }

    return clone(sanitizeEmployeeForClient(target));
  },

  async create(payload: {
    employeeId: string;
    fullName: string;
    email: string;
    phone: string;
    role: Role;
    staffGroup: StaffGroup;
    departmentId: string;
    specialty: string;
    hospitalName: string;
    employmentStatus: 'Active' | 'Inactive';
    initialPassword?: string;
  }): Promise<Employee> {
    const db = await ensureDb();
    const actor = await requireSignedInUser(db);
    if (!canManageEmployees(actor.role)) {
      throw new Error('Only Hospital Admins can add employees.');
    }

    const empCode = payload.employeeId.trim().toUpperCase();
    const email = payload.email.trim().toLowerCase();
    if (!empCode) throw new Error('Employee ID is required.');
    if (!payload.fullName.trim()) throw new Error('Full name is required.');
    if (!email || !email.includes('@')) throw new Error('Valid email is required.');

    if (db.employees.some((e) => e.employeeId.toUpperCase() === empCode)) {
      throw new Error(`Employee ID "${empCode}" already exists. Employee IDs must be unique.`);
    }
    if (db.employees.some((e) => e.email.toLowerCase() === email)) {
      throw new Error(`Email "${email}" already exists. Emails must be unique.`);
    }

    const nowIso = new Date().toISOString();
    const passwordHash = await hashPassword(
      payload.initialPassword?.trim() || 'CareGrid@2026'
    );

    const newEmp: Employee = {
      id: `emp_${empCode}_${Date.now()}`,
      employeeId: empCode,
      fullName: payload.fullName.trim(),
      email,
      phone: payload.phone.trim(),
      role: payload.role,
      staffGroup: payload.staffGroup,
      departmentId: payload.departmentId,
      specialty: payload.specialty.trim() || 'General',
      hospitalName: payload.hospitalName.trim() || db.settings.hospitalName,
      employmentStatus: payload.employmentStatus,
      accountStatus: payload.employmentStatus === 'Active' ? 'Active' : 'Disabled',
      passwordHash,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    db.employees.push(newEmp);
    recalculateWorkloadsAndNotify(db);
    appendAudit(
      db,
      actor,
      'EMPLOYEE_CREATED',
      'Employee',
      newEmp.id,
      `Created employee ${newEmp.fullName} (${newEmp.employeeId}) as ${newEmp.role}.`
    );
    persistDb(db);
    return clone(sanitizeEmployeeForClient(newEmp));
  },

  async update(
    id: string,
    patch: Partial<{
      employeeId: string;
      fullName: string;
      email: string;
      phone: string;
      role: Role;
      staffGroup: StaffGroup;
      departmentId: string;
      specialty: string;
      hospitalName: string;
      employmentStatus: 'Active' | 'Inactive';
      accountStatus: 'Active' | 'Invited' | 'Disabled';
    }>
  ): Promise<Employee> {
    const db = await ensureDb();
    const actor = await requireSignedInUser(db);
    if (!canManageEmployees(actor.role)) {
      throw new Error('Only Hospital Admins can edit employee records.');
    }

    const emp = db.employees.find((e) => e.id === id);
    if (!emp) throw new Error('Employee not found.');

    if (patch.employeeId !== undefined) {
      const cleanCode = patch.employeeId.trim().toUpperCase();
      if (!cleanCode) throw new Error('Employee ID cannot be empty.');
      if (
        db.employees.some(
          (e) => e.id !== id && e.employeeId.toUpperCase() === cleanCode
        )
      ) {
        throw new Error(`Employee ID "${cleanCode}" is already assigned to another employee.`);
      }
      emp.employeeId = cleanCode;
    }

    if (patch.email !== undefined) {
      const cleanEmail = patch.email.trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@')) {
        throw new Error('Valid email is required.');
      }
      if (
        db.employees.some(
          (e) => e.id !== id && e.email.toLowerCase() === cleanEmail
        )
      ) {
        throw new Error(`Email "${cleanEmail}" is already in use.`);
      }
      emp.email = cleanEmail;
    }

    if (patch.fullName !== undefined) {
      if (!patch.fullName.trim()) throw new Error('Full name is required.');
      emp.fullName = patch.fullName.trim();
    }
    if (patch.phone !== undefined) emp.phone = patch.phone.trim();
    if (patch.role !== undefined) emp.role = patch.role;
    if (patch.staffGroup !== undefined) emp.staffGroup = patch.staffGroup;
    if (patch.departmentId !== undefined) emp.departmentId = patch.departmentId;
    if (patch.specialty !== undefined) emp.specialty = patch.specialty.trim();
    if (patch.hospitalName !== undefined) emp.hospitalName = patch.hospitalName.trim();
    if (patch.employmentStatus !== undefined) emp.employmentStatus = patch.employmentStatus;
    if (patch.accountStatus !== undefined) emp.accountStatus = patch.accountStatus;
    emp.updatedAt = new Date().toISOString();

    recalculateWorkloadsAndNotify(db);
    appendAudit(
      db,
      actor,
      'EMPLOYEE_UPDATED',
      'Employee',
      emp.id,
      `Updated employee profile for ${emp.fullName} (${emp.employeeId}).`
    );
    persistDb(db);
    return clone(sanitizeEmployeeForClient(emp));
  },

  async deactivate(id: string): Promise<Employee> {
    const db = await ensureDb();
    const actor = await requireSignedInUser(db);
    if (!canManageEmployees(actor.role)) {
      throw new Error('Only Hospital Admins can deactivate employees.');
    }
    const emp = db.employees.find((e) => e.id === id);
    if (!emp) throw new Error('Employee not found.');
    if (emp.id === actor.id) {
      throw new Error('You cannot deactivate your own active administrator account.');
    }

    emp.employmentStatus = 'Inactive';
    emp.accountStatus = 'Disabled';
    emp.updatedAt = new Date().toISOString();
    appendAudit(
      db,
      actor,
      'EMPLOYEE_DEACTIVATED',
      'Employee',
      emp.id,
      `Deactivated employee ${emp.fullName} (${emp.employeeId}).`
    );
    persistDb(db);
    return clone(sanitizeEmployeeForClient(emp));
  },

  async listDepartments(): Promise<Department[]> {
    const db = await ensureDb();
    await requireSignedInUser(db);
    return clone(db.departments);
  },

  async getDepartmentById(id: string): Promise<Department> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);
    const dept = db.departments.find((d) => d.id === id);
    if (!dept) throw new Error('Department not found.');
    if (user.role === 'Department Head' && user.departmentId !== dept.id) {
      throw new Error('Unauthorised to view another department.');
    }
    return clone(dept);
  },

  async createDepartment(payload: {
    name: string;
    code: string;
    category: Department['category'];
    headEmployeeId: string | null;
    description: string;
  }): Promise<Department> {
    const db = await ensureDb();
    const actor = await requireSignedInUser(db);
    if (!canEditDepartments(actor.role)) {
      throw new Error('Only Hospital Admins can create departments.');
    }
    const name = payload.name.trim();
    const code = payload.code.trim().toUpperCase();
    if (!name || !code) throw new Error('Department name and code are required.');
    if (
      db.departments.some(
        (d) =>
          d.name.toLowerCase() === name.toLowerCase() ||
          d.code.toUpperCase() === code
      )
    ) {
      throw new Error('A department with this name or code already exists.');
    }

    const dept: Department = {
      id: `dept_${Date.now()}`,
      name,
      code,
      category: payload.category,
      headEmployeeId: payload.headEmployeeId,
      description: payload.description.trim(),
    };
    db.departments.push(dept);
    appendAudit(
      db,
      actor,
      'DEPARTMENT_CREATED',
      'Department',
      dept.id,
      `Created department ${dept.name} (${dept.code}).`
    );
    persistDb(db);
    return clone(dept);
  },

  async updateDepartment(
    id: string,
    patch: Partial<{
      name: string;
      code: string;
      category: Department['category'];
      headEmployeeId: string | null;
      description: string;
    }>
  ): Promise<Department> {
    const db = await ensureDb();
    const actor = await requireSignedInUser(db);
    if (!canEditDepartments(actor.role)) {
      throw new Error('Only Hospital Admins can edit departments.');
    }
    const dept = db.departments.find((d) => d.id === id);
    if (!dept) throw new Error('Department not found.');

    if (patch.name !== undefined) dept.name = patch.name.trim();
    if (patch.code !== undefined) dept.code = patch.code.trim().toUpperCase();
    if (patch.category !== undefined) dept.category = patch.category;
    if (patch.headEmployeeId !== undefined) dept.headEmployeeId = patch.headEmployeeId;
    if (patch.description !== undefined) dept.description = patch.description.trim();

    appendAudit(
      db,
      actor,
      'DEPARTMENT_UPDATED',
      'Department',
      dept.id,
      `Updated department ${dept.name} (${dept.code}).`
    );
    persistDb(db);
    return clone(dept);
  },

  async listInvitations(): Promise<Invitation[]> {
    const db = await ensureDb();
    const actor = await requireSignedInUser(db);
    if (!canManageInvitations(actor.role)) {
      throw new Error('Only Hospital Admins can manage invitations.');
    }
    return clone(db.invitations);
  },

  async createInvitation(payload: {
    fullName: string;
    email: string;
    role: Role;
    staffGroup: StaffGroup;
    departmentId: string;
    specialty: string;
  }): Promise<Invitation> {
    const db = await ensureDb();
    const actor = await requireSignedInUser(db);
    if (!canManageInvitations(actor.role)) {
      throw new Error('Only Hospital Admins can send invitations.');
    }
    const email = payload.email.trim().toLowerCase();
    if (!payload.fullName.trim()) throw new Error('Full name is required.');
    if (!email || !email.includes('@')) throw new Error('Valid email is required.');

    if (db.employees.some((e) => e.email.toLowerCase() === email)) {
      throw new Error(`An employee with email "${email}" already exists.`);
    }
    if (
      db.invitations.some(
        (i) => i.email.toLowerCase() === email && getInvitationStatus(i) === 'Pending'
      )
    ) {
      throw new Error(`A pending invitation already exists for "${email}".`);
    }

    const now = new Date();
    const expires = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const inv: Invitation = {
      id: `inv_${Date.now()}`,
      token: generateSecureToken(24),
      fullName: payload.fullName.trim(),
      email,
      role: payload.role,
      staffGroup: payload.staffGroup,
      departmentId: payload.departmentId,
      specialty: payload.specialty.trim() || 'General',
      invitedByEmployeeId: actor.id,
      createdAt: now.toISOString(),
      expiresAt: expires.toISOString(),
      usedAt: null,
      revokedAt: null,
    };

    db.invitations.unshift(inv);
    appendAudit(
      db,
      actor,
      'INVITATION_CREATED',
      'Invitation',
      inv.id,
      `Created invitation for ${inv.fullName} (${inv.email}) as ${inv.role}.`
    );
    persistDb(db);
    return clone(inv);
  },

  async resendInvitation(id: string): Promise<Invitation> {
    const db = await ensureDb();
    const actor = await requireSignedInUser(db);
    if (!canManageInvitations(actor.role)) {
      throw new Error('Only Hospital Admins can resend invitations.');
    }
    const inv = db.invitations.find((i) => i.id === id);
    if (!inv) throw new Error('Invitation not found.');
    if (inv.usedAt) throw new Error('Used invitations cannot be resent.');

    const now = new Date();
    inv.token = generateSecureToken(24);
    inv.revokedAt = null;
    inv.expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
    appendAudit(
      db,
      actor,
      'INVITATION_RESENT',
      'Invitation',
      inv.id,
      `Regenerated and resent invitation link for ${inv.email} (valid 7 days).`
    );
    persistDb(db);
    return clone(inv);
  },

  async revokeInvitation(id: string): Promise<Invitation> {
    const db = await ensureDb();
    const actor = await requireSignedInUser(db);
    if (!canManageInvitations(actor.role)) {
      throw new Error('Only Hospital Admins can revoke invitations.');
    }
    const inv = db.invitations.find((i) => i.id === id);
    if (!inv) throw new Error('Invitation not found.');
    if (inv.usedAt) throw new Error('Used invitations cannot be revoked.');

    inv.revokedAt = new Date().toISOString();
    appendAudit(
      db,
      actor,
      'INVITATION_REVOKED',
      'Invitation',
      inv.id,
      `Revoked invitation for ${inv.email}.`
    );
    persistDb(db);
    return clone(inv);
  },
};

export const shiftService = {
  async list(filters?: {
    departmentId?: string;
    date?: string;
    employeeId?: string;
  }): Promise<Shift[]> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);

    let list = db.shifts;
    if (!isManagerRole(user.role)) {
      list = list.filter((s) => s.assignedEmployeeId === user.id);
    } else if (user.role === 'Department Head') {
      list = list.filter((s) => s.departmentId === user.departmentId);
    }

    if (filters?.departmentId) {
      list = list.filter((s) => s.departmentId === filters.departmentId);
    }
    if (filters?.date) {
      list = list.filter((s) => s.date === filters.date);
    }
    if (filters?.employeeId) {
      list = list.filter((s) => s.assignedEmployeeId === filters.employeeId);
    }

    return clone(
      [...list].sort((a, b) => a.startTime.localeCompare(b.startTime))
    );
  },

  async previewValidation(payload: {
    departmentId: string;
    date: string;
    shiftType: ShiftType;
    requiredRole: Role;
    assignedEmployeeId: string | null;
    excludeShiftId?: string;
  }): Promise<{ valid: boolean; reasons: string[] }> {
    const db = await ensureDb();
    await requireSignedInUser(db);
    const bounds = getShiftBoundsForType(payload.date, payload.shiftType);
    const emp = payload.assignedEmployeeId
      ? db.employees.find((e) => e.id === payload.assignedEmployeeId) ?? null
      : null;

    return validateShiftAssignment({
      employee: emp,
      departmentId: payload.departmentId,
      requiredRole: payload.requiredRole,
      date: payload.date,
      startTime: bounds.startTime,
      endTime: bounds.endTime,
      shifts: db.shifts,
      leaves: db.leaveRequests,
      settings: db.settings,
      excludeShiftId: payload.excludeShiftId,
    });
  },

  async create(payload: {
    departmentId: string;
    date: string;
    shiftType: ShiftType;
    requiredRole: Role;
    assignedEmployeeId: string | null;
    notes?: string;
  }): Promise<Shift> {
    const db = await ensureDb();
    const actor = await requireSignedInUser(db);
    if (!canManageShifts(actor.role)) {
      throw new Error('Only Duty Managers and Department Heads can create shifts.');
    }
    if (
      actor.role === 'Department Head' &&
      payload.departmentId !== actor.departmentId
    ) {
      throw new Error('Department Heads can only create shifts in their own department.');
    }

    const bounds = getShiftBoundsForType(payload.date, payload.shiftType);
    const emp = payload.assignedEmployeeId
      ? db.employees.find((e) => e.id === payload.assignedEmployeeId) ?? null
      : null;
    if (payload.assignedEmployeeId && !emp) {
      throw new Error('Selected employee does not exist.');
    }

    const check = validateShiftAssignment({
      employee: emp,
      departmentId: payload.departmentId,
      requiredRole: payload.requiredRole,
      date: payload.date,
      startTime: bounds.startTime,
      endTime: bounds.endTime,
      shifts: db.shifts,
      leaves: db.leaveRequests,
      settings: db.settings,
    });
    if (!check.valid) {
      throw new Error(check.reasons.join(' '));
    }

    const nowIso = new Date().toISOString();
    const newShift: Shift = {
      id: `shift_${Date.now()}`,
      departmentId: payload.departmentId,
      date: payload.date,
      shiftType: payload.shiftType,
      startTime: bounds.startTime,
      endTime: bounds.endTime,
      requiredRole: payload.requiredRole,
      assignedEmployeeId: emp ? emp.id : null,
      status: emp ? 'Scheduled' : 'Uncovered',
      notes: payload.notes?.trim(),
      createdByEmployeeId: actor.id,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    db.shifts.push(newShift);
    recalculateWorkloadsAndNotify(db);

    const deptName =
      db.departments.find((d) => d.id === payload.departmentId)?.name ?? 'Department';
    if (emp) {
      pushNotification(
        db,
        emp.id,
        'Important',
        'New Shift Assigned',
        `You have been assigned a ${newShift.shiftType} shift in ${deptName} on ${newShift.date}.`,
        '/shifts'
      );
    }

    appendAudit(
      db,
      actor,
      'SHIFT_CREATED',
      'Shift',
      newShift.id,
      `Created ${newShift.shiftType} shift in ${deptName} on ${newShift.date} (${
        emp ? `${emp.fullName} ${emp.employeeId}` : 'Uncovered'
      }).`
    );
    persistDb(db);
    return clone(newShift);
  },

  async update(
    id: string,
    payload: {
      departmentId: string;
      date: string;
      shiftType: ShiftType;
      requiredRole: Role;
      assignedEmployeeId: string | null;
      notes?: string;
    }
  ): Promise<Shift> {
    const db = await ensureDb();
    const actor = await requireSignedInUser(db);
    if (!canManageShifts(actor.role)) {
      throw new Error('Only Duty Managers and Department Heads can edit shifts.');
    }

    const existing = db.shifts.find((s) => s.id === id);
    if (!existing) throw new Error('Shift not found.');
    if (
      actor.role === 'Department Head' &&
      (existing.departmentId !== actor.departmentId ||
        payload.departmentId !== actor.departmentId)
    ) {
      throw new Error('Department Heads can only edit shifts in their own department.');
    }

    const bounds = getShiftBoundsForType(payload.date, payload.shiftType);
    const emp = payload.assignedEmployeeId
      ? db.employees.find((e) => e.id === payload.assignedEmployeeId) ?? null
      : null;

    const check = validateShiftAssignment({
      employee: emp,
      departmentId: payload.departmentId,
      requiredRole: payload.requiredRole,
      date: payload.date,
      startTime: bounds.startTime,
      endTime: bounds.endTime,
      shifts: db.shifts,
      leaves: db.leaveRequests,
      settings: db.settings,
      excludeShiftId: id,
    });
    if (!check.valid) {
      throw new Error(check.reasons.join(' '));
    }

    const previousEmpId = existing.assignedEmployeeId;
    existing.departmentId = payload.departmentId;
    existing.date = payload.date;
    existing.shiftType = payload.shiftType;
    existing.startTime = bounds.startTime;
    existing.endTime = bounds.endTime;
    existing.requiredRole = payload.requiredRole;
    existing.assignedEmployeeId = emp ? emp.id : null;
    existing.status = emp ? 'Scheduled' : 'Uncovered';
    existing.notes = payload.notes?.trim();
    existing.updatedAt = new Date().toISOString();

    recalculateWorkloadsAndNotify(db);

    const deptName =
      db.departments.find((d) => d.id === payload.departmentId)?.name ?? 'Department';
    if (emp) {
      pushNotification(
        db,
        emp.id,
        'Important',
        'Shift Schedule Updated',
        `Your ${existing.shiftType} shift in ${deptName} on ${existing.date} has been updated.`,
        '/shifts'
      );
    }
    if (previousEmpId && previousEmpId !== emp?.id) {
      pushNotification(
        db,
        previousEmpId,
        'Important',
        'Shift Reassigned',
        `Your ${existing.shiftType} shift in ${deptName} on ${existing.date} was reassigned.`,
        '/shifts'
      );
    }

    appendAudit(
      db,
      actor,
      'SHIFT_UPDATED',
      'Shift',
      existing.id,
      `Updated shift on ${existing.date} (${deptName}) — assigned to ${
        emp ? `${emp.fullName} (${emp.employeeId})` : 'Uncovered'
      }.`
    );
    persistDb(db);
    return clone(existing);
  },

  async cancel(id: string, reason: string): Promise<Shift> {
    const db = await ensureDb();
    const actor = await requireSignedInUser(db);
    if (!canManageShifts(actor.role)) {
      throw new Error('Only Duty Managers and Department Heads can cancel shifts.');
    }
    const existing = db.shifts.find((s) => s.id === id);
    if (!existing) throw new Error('Shift not found.');
    if (
      actor.role === 'Department Head' &&
      existing.departmentId !== actor.departmentId
    ) {
      throw new Error('Department Heads can only cancel shifts in their own department.');
    }

    existing.status = 'Cancelled';
    existing.notes = reason.trim() || existing.notes;
    existing.updatedAt = new Date().toISOString();

    recalculateWorkloadsAndNotify(db);

    if (existing.assignedEmployeeId) {
      pushNotification(
        db,
        existing.assignedEmployeeId,
        'Important',
        'Shift Cancelled',
        `Your ${existing.shiftType} shift on ${existing.date} has been cancelled.`,
        '/shifts'
      );
    }
    appendAudit(
      db,
      actor,
      'SHIFT_CANCELLED',
      'Shift',
      existing.id,
      `Cancelled ${existing.shiftType} shift on ${existing.date}.`
    );
    persistDb(db);
    return clone(existing);
  },
};

export const autoScheduleService = {
  async generateDraft(params: {
    departmentId: string;
    startDate: string;
    days: 7 | 14;
    enabledShiftTypes: RosterShiftType[];
    minimums: AutoScheduleRoleMinimum[];
    replaceExisting: boolean;
  }): Promise<AutoScheduleDraft> {
    const db = await ensureDb();
    const actor = await requireSignedInUser(db);
    if (!canManageShifts(actor.role)) {
      throw new Error(
        'Only Duty Managers and Department Heads can generate auto-schedules.'
      );
    }
    if (
      actor.role === 'Department Head' &&
      params.departmentId !== actor.departmentId
    ) {
      throw new Error(
        'Department Heads can only generate auto-schedules for their own department.'
      );
    }

    const department = db.departments.find((d) => d.id === params.departmentId);
    if (!department) {
      throw new Error('Selected department was not found.');
    }
    if (!params.startDate) {
      throw new Error('Please choose a valid start date.');
    }
    if (params.days !== 7 && params.days !== 14) {
      throw new Error('Number of days must be 7 or 14.');
    }
    if (params.enabledShiftTypes.length === 0) {
      throw new Error('Select at least one shift type (Morning, Evening, or Night).');
    }

    const draft = generateAutoScheduleDraft({
      department,
      employees: db.employees,
      existingShifts: db.shifts,
      leaves: db.leaveRequests,
      settings: db.settings,
      startDate: params.startDate,
      days: params.days,
      enabledShiftTypes: params.enabledShiftTypes,
      minimums: params.minimums,
      replaceExisting: params.replaceExisting,
      includeEmptyRoles: true,
    });

    return clone(draft);
  },

  async editDraftCell(params: {
    draft: AutoScheduleDraft;
    employeeId: string;
    date: string;
    newShift: RosterShiftType | 'Off';
  }): Promise<AutoScheduleDraft> {
    const db = await ensureDb();
    const actor = await requireSignedInUser(db);
    if (!canManageShifts(actor.role)) {
      throw new Error(
        'Only Duty Managers and Department Heads can edit auto-schedule drafts.'
      );
    }
    if (
      actor.role === 'Department Head' &&
      params.draft.departmentId !== actor.departmentId
    ) {
      throw new Error(
        'Department Heads can only edit drafts for their own department.'
      );
    }

    const result = applyManualDraftCellEdit({
      draft: params.draft,
      employeeId: params.employeeId,
      date: params.date,
      newShift: params.newShift,
      employees: db.employees,
      existingShifts: db.shifts,
      leaves: db.leaveRequests,
      settings: db.settings,
    });

    if (result.error) {
      throw new Error(result.error);
    }

    return clone(result.draft);
  },

  async publishDraft(params: {
    draft: AutoScheduleDraft;
    replaceConfirmed: boolean;
  }): Promise<{
    createdCount: number;
    uncoveredCount: number;
    replacedCount: number;
  }> {
    const db = await ensureDb();
    const actor = await requireSignedInUser(db);
    if (!canManageShifts(actor.role)) {
      throw new Error(
        'Only Duty Managers and Department Heads can publish auto-schedules.'
      );
    }
    if (
      actor.role === 'Department Head' &&
      params.draft.departmentId !== actor.departmentId
    ) {
      throw new Error(
        'Department Heads can only publish schedules for their own department.'
      );
    }

    const department = db.departments.find(
      (d) => d.id === params.draft.departmentId
    );
    if (!department) {
      throw new Error('Department not found.');
    }

    if (params.draft.replaceExisting && !params.replaceConfirmed) {
      throw new Error(
        'Please confirm replacing existing published shifts before publishing.'
      );
    }

    const { baselineShifts, replacedShiftIds } = buildDraftBaselineShifts(
      params.draft,
      db.shifts
    );
    const replacedSet = new Set(replacedShiftIds);
    const workingShifts: Shift[] = [...baselineShifts];
    const nowIso = new Date().toISOString();
    const today = getTodayIST();

    const shiftsToCreate: Shift[] = [];
    const assignedDatesByEmployee = new Map<string, string[]>();
    let seq = 1;

    for (const cell of params.draft.cells) {
      if (cell.lockedExistingShiftId) continue;
      if (cell.assignedShift === 'Off') continue;

      const emp = db.employees.find((e) => e.id === cell.employeeId) ?? null;
      if (!emp) {
        throw new Error(`Employee ${cell.employeeCode} no longer exists.`);
      }
      const bounds = getRosterShiftBounds(cell.date, cell.assignedShift);
      const check = validateShiftAssignment({
        employee: emp,
        departmentId: params.draft.departmentId,
        requiredRole: cell.requiredRole,
        date: cell.date,
        startTime: bounds.startTime,
        endTime: bounds.endTime,
        shifts: workingShifts,
        leaves: db.leaveRequests,
        settings: db.settings,
      });
      if (!check.valid) {
        throw new Error(
          `Cannot publish ${emp.fullName} (${emp.employeeId}) on ${cell.date} (${cell.assignedShift}): ${check.reasons.join(' ')}`
        );
      }

      const newShift: Shift = {
        id: `shift_auto_${Date.now()}_${seq++}`,
        departmentId: params.draft.departmentId,
        date: cell.date,
        shiftType: cell.assignedShift,
        startTime: bounds.startTime,
        endTime: bounds.endTime,
        requiredRole: cell.requiredRole,
        assignedEmployeeId: emp.id,
        status: cell.date < today ? 'Completed' : 'Scheduled',
        notes: cell.coverReason ?? cell.note,
        createdByEmployeeId: actor.id,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      workingShifts.push(newShift);
      shiftsToCreate.push(newShift);

      const list = assignedDatesByEmployee.get(emp.id) ?? [];
      list.push(`${cell.date} (${cell.assignedShift})`);
      assignedDatesByEmployee.set(emp.id, list);
    }

    let uncoveredCount = 0;
    for (const unfilled of params.draft.unfilledSlots) {
      shiftsToCreate.push({
        id: `shift_auto_unfilled_${Date.now()}_${seq++}`,
        departmentId: params.draft.departmentId,
        date: unfilled.date,
        shiftType: unfilled.shiftType,
        ...getRosterShiftBounds(unfilled.date, unfilled.shiftType),
        requiredRole: unfilled.roleGroup,
        assignedEmployeeId: null,
        status: 'Uncovered',
        notes: `Unfilled (${unfilled.roleGroup}): ${unfilled.reason}`,
        createdByEmployeeId: actor.id,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      uncoveredCount += 1;
    }

    // Apply replacement cancellations only after full validation succeeds
    let replacedCount = 0;
    if (params.draft.replaceExisting && replacedSet.size > 0) {
      for (const s of db.shifts) {
        if (replacedSet.has(s.id)) {
          s.status = 'Cancelled';
          s.notes = s.notes
            ? `${s.notes} (Replaced by Auto-Schedule publish)`
            : 'Replaced by Auto-Schedule publish';
          s.updatedAt = nowIso;
          replacedCount += 1;
        }
      }
    }

    db.shifts.push(...shiftsToCreate);

    for (const [empId, entries] of assignedDatesByEmployee.entries()) {
      pushNotification(
        db,
        empId,
        'Important',
        'New Shift Roster Published',
        `You have ${entries.length} new shift(s) in ${department.name} (${params.draft.startDate}, ${params.draft.days} days): ${entries.slice(0, 4).join(', ')}${entries.length > 4 ? ` +${entries.length - 4} more` : ''}.`,
        '/shifts'
      );
    }

    recalculateWorkloadsAndNotify(db);

    const endDate =
      params.draft.dates[params.draft.dates.length - 1] ?? params.draft.startDate;
    appendAudit(
      db,
      actor,
      'AUTO_SCHEDULE_PUBLISHED',
      'AutoSchedule',
      params.draft.id,
      `Published ${params.draft.days}-day Auto-Schedule for ${department.name} (${params.draft.startDate} to ${endDate}): ${
        shiftsToCreate.length - uncoveredCount
      } assigned shift(s), ${uncoveredCount} unfilled slot(s)${
        replacedCount > 0 ? `, ${replacedCount} existing shift(s) replaced` : ''
      }.`
    );

    persistDb(db);
    return {
      createdCount: shiftsToCreate.length - uncoveredCount,
      uncoveredCount,
      replacedCount,
    };
  },
};

function getShiftBoundsForType(
  date: string,
  shiftType: ShiftType
): { startTime: string; endTime: string } {
  switch (shiftType) {
    case 'Morning':
      return getShiftBounds(date, 7, 0, 15, 0);
    case 'Evening':
      return getShiftBounds(date, 15, 0, 23, 0);
    case 'Night':
      return getShiftBounds(date, 23, 0, 7, 0);
    case 'Corporate':
      return getShiftBounds(date, 9, 0, 17, 0);
  }
}

export const leaveService = {
  async list(): Promise<LeaveRequest[]> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);

    let list = db.leaveRequests;
    if (!isManagerRole(user.role)) {
      list = list.filter((l) => l.employeeId === user.id);
    } else if (user.role === 'Department Head') {
      list = list.filter((l) => l.departmentId === user.departmentId);
    }

    // Redact sick-leave reason text for unauthorised viewers (including Hospital Admin)
    const redacted = list.map((l) => {
      if (!canViewSickLeaveReason(user, l)) {
        return {
          ...l,
          reason: '[Restricted: Sick-leave reason visible only to employee, Duty Manager, and Department Head]',
        };
      }
      return l;
    });

    // Urgent items first, then newest submitted
    return clone(
      redacted.sort((a, b) => {
        if (a.status === 'Pending' && b.status !== 'Pending') return -1;
        if (a.status !== 'Pending' && b.status === 'Pending') return 1;
        if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
        return b.submittedAt.localeCompare(a.submittedAt);
      })
    );
  },

  async submit(payload: {
    leaveType: LeaveType;
    urgent: boolean;
    startDate: string;
    endDate: string;
    reason: string;
  }): Promise<LeaveRequest> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);

    if (!payload.startDate || !payload.endDate) {
      throw new Error('Start and end dates are required.');
    }
    if (payload.endDate < payload.startDate) {
      throw new Error('End date cannot be earlier than start date.');
    }
    if (!payload.reason.trim()) {
      throw new Error('Please provide a reason for your request.');
    }

    const req: LeaveRequest = {
      id: `leave_${Date.now()}`,
      employeeId: user.id,
      departmentId: user.departmentId,
      leaveType: payload.leaveType,
      urgent: payload.urgent,
      startDate: payload.startDate,
      endDate: payload.endDate,
      reason: payload.reason.trim(),
      status: 'Pending',
      submittedAt: new Date().toISOString(),
      reviewedByEmployeeId: null,
      reviewedAt: null,
      reviewComment: null,
      replacementAssignedEmployeeId: null,
    };

    db.leaveRequests.unshift(req);
    const deptName =
      db.departments.find((d) => d.id === user.departmentId)?.name ?? 'Department';

    notifyManagers(
      db,
      user.departmentId,
      req.urgent ? 'Urgent' : 'Important',
      req.urgent
        ? `Urgent ${req.leaveType}: ${user.fullName}`
        : `Leave Request: ${user.fullName}`,
      `${user.fullName} (${deptName}) requested ${req.leaveType} from ${req.startDate} to ${req.endDate}.`,
      '/leave'
    );

    appendAudit(
      db,
      user,
      'LEAVE_SUBMITTED',
      'LeaveRequest',
      req.id,
      `${user.fullName} (${user.employeeId}) submitted ${req.leaveType} (${req.startDate} to ${req.endDate})${
        req.urgent ? ' [URGENT]' : ''
      }.`
    );
    persistDb(db);
    return clone(req);
  },

  async getReviewImpact(leaveId: string): Promise<{
    affectedShifts: Shift[];
    departmentScheduledCount: number;
    candidatesByShift: Record<string, CoverageCandidate[]>;
  }> {
    const db = await ensureDb();
    const actor = await requireSignedInUser(db);
    if (!canReviewLeave(actor.role)) {
      throw new Error('Only Duty Managers and Department Heads can review leave requests.');
    }
    const leave = db.leaveRequests.find((l) => l.id === leaveId);
    if (!leave) throw new Error('Leave request not found.');
    if (
      actor.role === 'Department Head' &&
      leave.departmentId !== actor.departmentId
    ) {
      throw new Error('Department Heads can only review leave in their own department.');
    }

    const dates = new Set(enumerateDates(leave.startDate, leave.endDate));
    const affectedShifts = db.shifts.filter(
      (s) =>
        s.assignedEmployeeId === leave.employeeId &&
        s.status !== 'Cancelled' &&
        dates.has(s.date)
    );
    const departmentScheduledCount = db.shifts.filter(
      (s) =>
        s.departmentId === leave.departmentId &&
        s.status === 'Scheduled' &&
        dates.has(s.date)
    ).length;

    const candidatesByShift: Record<string, CoverageCandidate[]> = {};
    for (const shift of affectedShifts) {
      candidatesByShift[shift.id] = evaluateCoverageCandidates({
        employees: db.employees,
        departments: db.departments,
        shifts: db.shifts,
        leaves: db.leaveRequests,
        workloads: db.workloadAssessments,
        settings: db.settings,
        targetDepartmentId: shift.departmentId,
        requiredRole: shift.requiredRole,
        requiredSpecialty: '',
        date: shift.date,
        startTime: shift.startTime,
        endTime: shift.endTime,
        hospitalName: db.settings.hospitalName,
        excludeEmployeeId: leave.employeeId,
      });
    }

    return {
      affectedShifts: clone(affectedShifts),
      departmentScheduledCount,
      candidatesByShift: clone(candidatesByShift),
    };
  },

  async review(params: {
    leaveId: string;
    decision: 'Approved' | 'Rejected';
    comment: string;
    replacements?: Record<string, string>; // shiftId -> candidateEmployeeId
  }): Promise<LeaveRequest> {
    const db = await ensureDb();
    const actor = await requireSignedInUser(db);
    if (!canReviewLeave(actor.role)) {
      throw new Error('Only Duty Managers and Department Heads can review leave requests.');
    }

    const leave = db.leaveRequests.find((l) => l.id === params.leaveId);
    if (!leave) throw new Error('Leave request not found.');
    if (leave.status !== 'Pending') {
      throw new Error(`This leave request is already ${leave.status.toLowerCase()}.`);
    }
    if (
      actor.role === 'Department Head' &&
      leave.departmentId !== actor.departmentId
    ) {
      throw new Error('Department Heads can only review leave in their own department.');
    }

    const nowIso = new Date().toISOString();
    leave.status = params.decision;
    leave.reviewedByEmployeeId = actor.id;
    leave.reviewedAt = nowIso;
    leave.reviewComment = params.comment.trim() || null;

    const emp = db.employees.find((e) => e.id === leave.employeeId);
    const deptName =
      db.departments.find((d) => d.id === leave.departmentId)?.name ?? 'Department';

    // IMPORTANT: Approving leave NEVER silently changes shifts;
    // shifts ONLY change for explicitly confirmed replacements!
    if (params.decision === 'Approved' && params.replacements) {
      for (const [shiftId, replacementEmpId] of Object.entries(params.replacements)) {
        if (!replacementEmpId) continue;
        const shift = db.shifts.find((s) => s.id === shiftId);
        const replacement = db.employees.find((e) => e.id === replacementEmpId);
        if (!shift || !replacement) continue;

        const check = validateShiftAssignment({
          employee: replacement,
          departmentId: shift.departmentId,
          requiredRole: shift.requiredRole,
          date: shift.date,
          startTime: shift.startTime,
          endTime: shift.endTime,
          shifts: db.shifts,
          leaves: db.leaveRequests,
          settings: db.settings,
          excludeShiftId: shift.id,
        });
        if (!check.valid) {
          throw new Error(
            `Cannot assign replacement ${replacement.fullName}: ${check.reasons.join(' ')}`
          );
        }

        const oldEmpId = shift.assignedEmployeeId;
        shift.assignedEmployeeId = replacement.id;
        shift.status = 'Scheduled';
        shift.updatedAt = nowIso;
        shift.notes = `Replacement confirmed for ${emp?.fullName ?? 'staff'} on approved leave.`;
        leave.replacementAssignedEmployeeId = replacement.id;

        pushNotification(
          db,
          replacement.id,
          'Important',
          'Replacement Shift Confirmed',
          `You have been confirmed to cover ${shift.shiftType} shift in ${deptName} on ${shift.date}.`,
          '/shifts'
        );
        appendAudit(
          db,
          actor,
          'LEAVE_REPLACEMENT_CONFIRMED',
          'Shift',
          shift.id,
          `Confirmed ${replacement.fullName} (${replacement.employeeId}) as replacement for ${
            oldEmpId ?? 'unassigned'
          } on ${shift.date} (${deptName}).`
        );
      }
      recalculateWorkloadsAndNotify(db);
    }

    pushNotification(
      db,
      leave.employeeId,
      'Important',
      `Leave Request ${params.decision}`,
      `Your ${leave.leaveType} request (${leave.startDate} to ${leave.endDate}) was ${params.decision.toLowerCase()}.`,
      '/leave'
    );

    appendAudit(
      db,
      actor,
      `LEAVE_${params.decision.toUpperCase()}`,
      'LeaveRequest',
      leave.id,
      `${params.decision} ${leave.leaveType} for ${emp?.fullName ?? leave.employeeId} (${leave.startDate} to ${leave.endDate}).`
    );

    persistDb(db);
    return clone(leave);
  },
};

export const attendanceService = {
  async generateKioskSession(attendancePoint?: string): Promise<{
    session: QrSession;
    rawToken: string;
    qrPayload: string;
  }> {
    const db = await ensureDb();
    const actor = await requireSignedInUser(db);
    if (!canAccessKioskQR(actor.role)) {
      throw new Error('Only Hospital Admins and Duty Managers can operate the kiosk QR.');
    }

    const point = attendancePoint?.trim() || db.settings.defaultAttendancePoint;
    const now = new Date();
    const nowIso = now.toISOString();

    // Expire previous unused active sessions for the same point so replaced tokens stop working immediately
    for (const s of db.qrSessions) {
      if (!s.used && s.attendancePoint === point && s.expiresAt > nowIso) {
        s.expiresAt = nowIso;
      }
    }

    const rawToken = generateSecureToken(28);
    const tokenHash = await sha256Hex(rawToken);
    const ttlMs = db.settings.qrRefreshSeconds * 1000;

    const session: QrSession = {
      id: `qr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      tokenHash,
      hospitalName: db.settings.hospitalName,
      attendancePoint: point,
      issuedAt: nowIso,
      expiresAt: new Date(now.getTime() + ttlMs).toISOString(),
      used: false,
    };

    db.qrSessions.unshift(session);
    // Keep last 100 sessions bounded
    if (db.qrSessions.length > 100) {
      db.qrSessions = db.qrSessions.slice(0, 100);
    }
    persistDb(db);

    return {
      session: clone(session),
      rawToken,
      qrPayload: `CAREGRID:${rawToken}`,
    };
  },

  async getMyAttendanceState(): Promise<{
    openCheckIn: AttendanceRecord | null;
    todayShift: Shift | null;
    recentRecords: AttendanceRecord[];
    myExceptions: AttendanceException[];
  }> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);
    const today = getTodayIST();

    const myRecords = db.attendanceRecords
      .filter((r) => r.employeeId === user.id)
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));

    const openCheckIn =
      myRecords.find(
        (r) =>
          r.action === 'Check-in' &&
          r.checkOutTime === null &&
          (r.status === 'Verified' || r.status === 'Approved by Exception')
      ) ?? null;

    const todayShift =
      db.shifts.find(
        (s) =>
          s.assignedEmployeeId === user.id &&
          s.date === today &&
          s.status !== 'Cancelled'
      ) ?? null;

    const myExceptions = db.attendanceExceptions
      .filter((e) => e.employeeId === user.id)
      .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));

    return {
      openCheckIn: clone(openCheckIn),
      todayShift: clone(todayShift),
      recentRecords: clone(myRecords.slice(0, 15)),
      myExceptions: clone(myExceptions),
    };
  },

  async verifyScan(params: {
    qrText: string;
    verificationMethod: 'QR Scan' | 'Upload QR' | 'Backup Code';
    coords: { lat: number; lng: number; accuracyMeters: number } | null;
    gpsError?: string;
  }): Promise<AttendanceRecord> {
    const db = await ensureDb();
    // Step 1: Employee is signed in and active (never trust client-supplied employee/role/hospital)
    const user = await requireSignedInUser(db);
    const now = new Date();
    const nowIso = now.toISOString();
    const today = getTodayIST(now);

    // Step 2: Token hash exists, not expired, not used, matches hospital
    const normalizedToken = normalizeQrPayload(params.qrText);
    let qrPassed = false;
    let qrReason = '';
    let matchedSession: QrSession | undefined;

    if (!normalizedToken || normalizedToken.length < 16) {
      qrReason = 'QR code or backup code format is invalid.';
    } else {
      const tokenHash = await sha256Hex(normalizedToken);
      matchedSession = db.qrSessions.find((s) => s.tokenHash === tokenHash);
      if (!matchedSession) {
        qrReason = 'QR token is unrecognised or has been replaced.';
      } else if (matchedSession.used) {
        qrReason = 'QR token has already been used.';
      } else if (new Date(matchedSession.expiresAt).getTime() < now.getTime()) {
        qrReason = 'QR token has expired. Please scan the refreshed kiosk code.';
      } else if (matchedSession.hospitalName !== db.settings.hospitalName) {
        qrReason = 'QR token belongs to a different hospital location.';
      } else {
        qrPassed = true;
        qrReason = `Valid kiosk token at ${matchedSession.attendancePoint}.`;
      }
    }

    // Step 3 & 4: GPS geofence + GPS accuracy (or Admin Test Tools if explicitly enabled)
    let gpsPassed = false;
    let gpsReason = '';
    let gpsDistanceMeters: number | null = null;
    let gpsAccuracyMeters: number | null = null;
    let gpsSource: 'device gps' | 'test location' = 'device gps';

    if (db.settings.testToolsEnabled) {
      gpsSource = 'test location';
      gpsAccuracyMeters = 12;
      if (db.settings.testLocationMode === 'inside') {
        gpsDistanceMeters = 18;
        gpsPassed = true;
        gpsReason = `Test location inside hospital (${gpsDistanceMeters}m from centre, ${gpsAccuracyMeters}m accuracy).`;
      } else {
        gpsDistanceMeters = db.settings.geofenceRadiusMeters + 140;
        gpsPassed = false;
        gpsReason = `Test location outside hospital (${gpsDistanceMeters}m from centre; allowed ${db.settings.geofenceRadiusMeters}m).`;
      }
    } else if (!params.coords) {
      gpsReason =
        params.gpsError ||
        'GPS location unavailable or permission denied.';
    } else {
      gpsAccuracyMeters = Math.round(params.coords.accuracyMeters);
      gpsDistanceMeters = calculateDistanceMeters(
        params.coords.lat,
        params.coords.lng,
        db.settings.geofenceLat,
        db.settings.geofenceLng
      );

      if (gpsAccuracyMeters > db.settings.maxGpsAccuracyMeters) {
        gpsPassed = false;
        gpsReason = `GPS accuracy (${gpsAccuracyMeters}m) is worse than maximum allowed (${db.settings.maxGpsAccuracyMeters}m).`;
      } else if (gpsDistanceMeters > db.settings.geofenceRadiusMeters) {
        gpsPassed = false;
        gpsReason = `Location is ${gpsDistanceMeters}m from hospital centre (allowed radius: ${db.settings.geofenceRadiusMeters}m).`;
      } else {
        gpsPassed = true;
        gpsReason = `Inside geofence (${gpsDistanceMeters}m from centre, accuracy ${gpsAccuracyMeters}m).`;
      }
    }

    // Step 5: Check shift today or within reasonable window (+/- 3h of active shift)
    const nowMs = now.getTime();
    const matchingShift =
      db.shifts.find((s) => {
        if (s.assignedEmployeeId !== user.id || s.status === 'Cancelled') return false;
        if (s.date === today) return true;
        const start = new Date(s.startTime).getTime() - 3 * 60 * 60 * 1000;
        const end = new Date(s.endTime).getTime() + 3 * 60 * 60 * 1000;
        return nowMs >= start && nowMs <= end;
      }) ?? null;

    // Step 6: Decide check-in or check-out from employee's open record
    const openCheckIn = db.attendanceRecords.find(
      (r) =>
        r.employeeId === user.id &&
        r.action === 'Check-in' &&
        r.checkOutTime === null &&
        (r.status === 'Verified' || r.status === 'Approved by Exception')
    );

    const action: 'Check-in' | 'Check-out' = openCheckIn ? 'Check-out' : 'Check-in';

    let finalStatus: AttendanceRecord['status'] = 'Failed Verification';
    if (qrPassed && gpsPassed) {
      if (!matchingShift && action === 'Check-in') {
        finalStatus = 'Pending Review';
        qrReason = `${qrReason} (Note: No scheduled shift found today.)`;
      } else {
        finalStatus = 'Verified';
      }
    }

    // Step 7: Mark token as used and save attendance record atomically
    if (matchedSession && qrPassed) {
      matchedSession.used = true;
      matchedSession.usedByEmployeeId = user.id;
      matchedSession.usedAt = nowIso;
    }

    let savedRecord: AttendanceRecord;
    if (action === 'Check-out' && openCheckIn && finalStatus === 'Verified') {
      openCheckIn.checkOutTime = nowIso;
      savedRecord = {
        id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        employeeId: user.id,
        departmentId: user.departmentId,
        shiftId: openCheckIn.shiftId ?? matchingShift?.id ?? null,
        hospitalName: db.settings.hospitalName,
        attendancePoint:
          matchedSession?.attendancePoint ?? db.settings.defaultAttendancePoint,
        action: 'Check-out',
        checkInTime: openCheckIn.checkInTime,
        checkOutTime: nowIso,
        timestamp: nowIso,
        date: today,
        qrPassed,
        qrReason,
        gpsPassed,
        gpsReason,
        gpsDistanceMeters,
        gpsAccuracyMeters,
        gpsSource,
        status: finalStatus,
        verificationMethod: params.verificationMethod,
      };
    } else {
      savedRecord = {
        id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        employeeId: user.id,
        departmentId: user.departmentId,
        shiftId: matchingShift?.id ?? null,
        hospitalName: db.settings.hospitalName,
        attendancePoint:
          matchedSession?.attendancePoint ?? db.settings.defaultAttendancePoint,
        action,
        checkInTime: action === 'Check-in' ? nowIso : openCheckIn?.checkInTime ?? null,
        checkOutTime: action === 'Check-out' ? nowIso : null,
        timestamp: nowIso,
        date: today,
        qrPassed,
        qrReason,
        gpsPassed,
        gpsReason,
        gpsDistanceMeters,
        gpsAccuracyMeters,
        gpsSource,
        status: finalStatus,
        verificationMethod: params.verificationMethod,
      };
    }

    db.attendanceRecords.unshift(savedRecord);

    // If verified without scheduled shift -> auto-create Pending Review exception item
    if (finalStatus === 'Pending Review' && !matchingShift) {
      const exc: AttendanceException = {
        id: `exc_${Date.now()}`,
        attendanceRecordId: savedRecord.id,
        employeeId: user.id,
        departmentId: user.departmentId,
        date: today,
        requestedAt: nowIso,
        reason: 'No scheduled shift found for today.',
        failureSummary: 'No scheduled shift',
        qrPassed,
        qrReason,
        gpsPassed,
        gpsReason,
        gpsDistanceMeters,
        gpsAccuracyMeters,
        gpsSource,
        status: 'Pending Review',
        reviewedByEmployeeId: null,
        reviewedAt: null,
        reviewComment: null,
      };
      db.attendanceExceptions.unshift(exc);
      notifyManagers(
        db,
        user.departmentId,
        'Important',
        'Attendance Pending Review (No Scheduled Shift)',
        `${user.fullName} (${user.employeeId}) scanned attendance without a scheduled shift today.`,
        '/attendance/exceptions'
      );
    }

    // Step 8: Create audit entry and notification
    appendAudit(
      db,
      user,
      `ATTENDANCE_${action.toUpperCase().replace('-', '_')}`,
      'AttendanceRecord',
      savedRecord.id,
      `${user.fullName} (${user.employeeId}) ${action} — ${savedRecord.status} (${savedRecord.verificationMethod}, ${savedRecord.gpsSource}).`
    );

    pushNotification(
      db,
      user.id,
      'Routine',
      `${action} ${savedRecord.status}`,
      `${action} at ${savedRecord.attendancePoint}: ${savedRecord.status}.`,
      '/attendance'
    );

    persistDb(db);
    return clone(savedRecord);
  },

  async submitExceptionRequest(params: {
    attendanceRecordId: string;
    reason: string;
  }): Promise<AttendanceException> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);
    if (!params.reason.trim()) {
      throw new Error('Please enter a reason for the exception request.');
    }

    const rec = db.attendanceRecords.find(
      (r) => r.id === params.attendanceRecordId && r.employeeId === user.id
    );
    if (!rec) throw new Error('Attendance record not found.');

    if (
      db.attendanceExceptions.some((e) => e.attendanceRecordId === rec.id)
    ) {
      throw new Error('An exception request has already been submitted for this scan.');
    }

    rec.status = 'Pending Review';
    const failures: string[] = [];
    if (!rec.qrPassed) failures.push(`QR failed (${rec.qrReason})`);
    if (!rec.gpsPassed) failures.push(`GPS failed (${rec.gpsReason})`);

    const exc: AttendanceException = {
      id: `exc_${Date.now()}`,
      attendanceRecordId: rec.id,
      employeeId: user.id,
      departmentId: user.departmentId,
      date: rec.date,
      requestedAt: new Date().toISOString(),
      reason: params.reason.trim(),
      failureSummary: failures.join('; ') || 'Verification pending review',
      qrPassed: rec.qrPassed,
      qrReason: rec.qrReason,
      gpsPassed: rec.gpsPassed,
      gpsReason: rec.gpsReason,
      gpsDistanceMeters: rec.gpsDistanceMeters,
      gpsAccuracyMeters: rec.gpsAccuracyMeters,
      gpsSource: rec.gpsSource,
      status: 'Pending Review',
      reviewedByEmployeeId: null,
      reviewedAt: null,
      reviewComment: null,
    };

    db.attendanceExceptions.unshift(exc);
    notifyManagers(
      db,
      user.departmentId,
      'Important',
      `Attendance Exception Requested: ${user.fullName}`,
      `${user.fullName} (${user.employeeId}) requested review: ${exc.failureSummary}.`,
      '/attendance/exceptions'
    );
    appendAudit(
      db,
      user,
      'ATTENDANCE_EXCEPTION_REQUESTED',
      'AttendanceException',
      exc.id,
      `${user.fullName} (${user.employeeId}) requested attendance exception: ${exc.failureSummary}.`
    );
    persistDb(db);
    return clone(exc);
  },

  async listRecords(filters?: {
    date?: string;
    departmentId?: string;
    status?: string;
  }): Promise<AttendanceRecord[]> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);

    let list = db.attendanceRecords;
    if (!isManagerRole(user.role)) {
      list = list.filter((r) => r.employeeId === user.id);
    } else if (user.role === 'Department Head') {
      list = list.filter((r) => r.departmentId === user.departmentId);
    }

    if (filters?.date) list = list.filter((r) => r.date === filters.date);
    if (filters?.departmentId) {
      list = list.filter((r) => r.departmentId === filters.departmentId);
    }
    if (filters?.status) list = list.filter((r) => r.status === filters.status);

    return clone(
      [...list].sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    );
  },

  async listExceptions(): Promise<AttendanceException[]> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);
    if (!isManagerRole(user.role)) {
      return clone(
        db.attendanceExceptions.filter((e) => e.employeeId === user.id)
      );
    }
    if (user.role === 'Department Head') {
      return clone(
        db.attendanceExceptions.filter((e) => e.departmentId === user.departmentId)
      );
    }
    return clone(db.attendanceExceptions);
  },

  async resolveException(params: {
    exceptionId: string;
    decision: 'Approved by Exception' | 'Rejected';
    comment: string;
  }): Promise<AttendanceException> {
    const db = await ensureDb();
    const actor = await requireSignedInUser(db);
    if (!canResolveExceptions(actor.role)) {
      throw new Error('Only Duty Managers and Department Heads can resolve exceptions.');
    }

    const exc = db.attendanceExceptions.find((e) => e.id === params.exceptionId);
    if (!exc) throw new Error('Exception not found.');
    if (exc.status !== 'Pending Review') {
      throw new Error('This exception has already been resolved.');
    }
    if (
      actor.role === 'Department Head' &&
      exc.departmentId !== actor.departmentId
    ) {
      throw new Error('Department Heads can only resolve exceptions in their own department.');
    }

    const nowIso = new Date().toISOString();
    exc.status = params.decision;
    exc.reviewedByEmployeeId = actor.id;
    exc.reviewedAt = nowIso;
    exc.reviewComment = params.comment.trim() || null;

    // Keep original failed QR/GPS evidence untouched; update status to Approved by Exception (never Verified)
    const rec = db.attendanceRecords.find((r) => r.id === exc.attendanceRecordId);
    if (rec) {
      rec.status = params.decision;
    }

    const emp = db.employees.find((e) => e.id === exc.employeeId);
    pushNotification(
      db,
      exc.employeeId,
      'Important',
      `Attendance Exception ${params.decision === 'Approved by Exception' ? 'Approved' : 'Rejected'}`,
      `Your attendance exception from ${exc.date} was marked "${params.decision}".`,
      '/attendance'
    );

    appendAudit(
      db,
      actor,
      'ATTENDANCE_EXCEPTION_RESOLVED',
      'AttendanceException',
      exc.id,
      `Marked attendance exception for ${emp?.fullName ?? exc.employeeId} (${exc.date}) as ${params.decision}.`
    );

    persistDb(db);
    return clone(exc);
  },
};

export const workloadService = {
  async listAssessments(): Promise<WorkloadAssessment[]> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);
    if (!canViewWorkload(user.role)) {
      throw new Error('Unauthorised to view team workload assessments.');
    }

    // Recalculate dynamically on page load from stored shifts/settings
    recalculateWorkloadsAndNotify(db);
    persistDb(db);

    if (user.role === 'Department Head') {
      const deptEmpIds = new Set(
        db.employees
          .filter((e) => e.departmentId === user.departmentId)
          .map((e) => e.id)
      );
      return clone(
        db.workloadAssessments.filter((w) => deptEmpIds.has(w.employeeId))
      );
    }
    return clone(db.workloadAssessments);
  },
};

export const emergencyService = {
  async list(): Promise<EmergencyRequest[]> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);
    if (!isManagerRole(user.role)) {
      throw new Error('Unauthorised to view emergency staffing requests.');
    }

    let list = db.emergencyRequests;
    if (user.role === 'Department Head') {
      list = list.filter((r) => r.departmentId === user.departmentId);
    }
    return clone(
      [...list].sort((a, b) => {
        if (a.status === 'Open' && b.status !== 'Open') return -1;
        if (a.status !== 'Open' && b.status === 'Open') return 1;
        return b.createdAt.localeCompare(a.createdAt);
      })
    );
  },

  async getById(id: string): Promise<EmergencyRequest> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);
    if (!isManagerRole(user.role)) {
      throw new Error('Unauthorised to view emergency staffing requests.');
    }
    const req = db.emergencyRequests.find((r) => r.id === id);
    if (!req) throw new Error('Emergency request not found.');
    if (
      user.role === 'Department Head' &&
      req.departmentId !== user.departmentId
    ) {
      throw new Error('Department Heads can only view emergency requests for their own department.');
    }
    return clone(req);
  },

  async create(payload: {
    departmentId: string;
    requiredRole: Role;
    requiredSpecialty: string;
    date: string;
    shiftType: ShiftType;
    reason: string;
  }): Promise<EmergencyRequest> {
    const db = await ensureDb();
    const actor = await requireSignedInUser(db);
    if (!canManageEmergency(actor.role)) {
      throw new Error('Only Duty Managers and Department Heads can create emergency requests.');
    }
    if (
      actor.role === 'Department Head' &&
      payload.departmentId !== actor.departmentId
    ) {
      throw new Error('Department Heads can only raise requests for their own department.');
    }
    if (!payload.reason.trim()) {
      throw new Error('Please specify the reason for emergency staffing.');
    }

    const bounds = getShiftBoundsForType(payload.date, payload.shiftType);
    const nowIso = new Date().toISOString();

    // Create an uncovered shift linked to this emergency request
    const uncoveredShift: Shift = {
      id: `shift_emerg_${Date.now()}`,
      departmentId: payload.departmentId,
      date: payload.date,
      shiftType: payload.shiftType,
      startTime: bounds.startTime,
      endTime: bounds.endTime,
      requiredRole: payload.requiredRole,
      assignedEmployeeId: null,
      status: 'Uncovered',
      notes: `Emergency request: ${payload.reason.trim()}`,
      createdByEmployeeId: actor.id,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    db.shifts.push(uncoveredShift);

    const req: EmergencyRequest = {
      id: `emerg_${Date.now()}`,
      departmentId: payload.departmentId,
      requiredRole: payload.requiredRole,
      requiredSpecialty: payload.requiredSpecialty.trim(),
      date: payload.date,
      startTime: bounds.startTime,
      endTime: bounds.endTime,
      shiftId: uncoveredShift.id,
      reason: payload.reason.trim(),
      status: 'Open',
      createdByEmployeeId: actor.id,
      createdAt: nowIso,
      filledByEmployeeId: null,
      filledAt: null,
    };
    db.emergencyRequests.unshift(req);

    const deptName =
      db.departments.find((d) => d.id === payload.departmentId)?.name ?? 'Department';
    notifyManagers(
      db,
      payload.departmentId,
      'Urgent',
      `Open Emergency Request: ${deptName}`,
      `${payload.requiredRole} needed in ${deptName} on ${payload.date} (${payload.shiftType}).`,
      `/emergency/${req.id}/candidates`
    );

    appendAudit(
      db,
      actor,
      'EMERGENCY_REQUEST_CREATED',
      'EmergencyRequest',
      req.id,
      `Created emergency request for ${payload.requiredRole} in ${deptName} on ${payload.date}.`
    );
    persistDb(db);
    return clone(req);
  },

  async getCandidates(requestId: string): Promise<CoverageCandidate[]> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);
    if (!isManagerRole(user.role)) {
      throw new Error('Unauthorised to view replacement candidates.');
    }

    const req = db.emergencyRequests.find((r) => r.id === requestId);
    if (!req) throw new Error('Emergency request not found.');
    if (
      user.role === 'Department Head' &&
      req.departmentId !== user.departmentId
    ) {
      throw new Error('Department Heads can only view candidates for their own department.');
    }

    recalculateWorkloadsAndNotify(db);
    const candidates = evaluateCoverageCandidates({
      employees: db.employees,
      departments: db.departments,
      shifts: db.shifts,
      leaves: db.leaveRequests,
      workloads: db.workloadAssessments,
      settings: db.settings,
      targetDepartmentId: req.departmentId,
      requiredRole: req.requiredRole,
      requiredSpecialty: req.requiredSpecialty,
      date: req.date,
      startTime: req.startTime,
      endTime: req.endTime,
      hospitalName: db.settings.hospitalName,
    });

    return clone(candidates);
  },

  async confirmReplacement(
    requestId: string,
    candidateEmployeeId: string
  ): Promise<EmergencyRequest> {
    const db = await ensureDb();
    const actor = await requireSignedInUser(db);
    if (!canManageEmergency(actor.role)) {
      throw new Error('Only Duty Managers and Department Heads can confirm emergency replacements.');
    }

    const req = db.emergencyRequests.find((r) => r.id === requestId);
    if (!req) throw new Error('Emergency request not found.');
    if (req.status !== 'Open') {
      throw new Error(`This request is already ${req.status.toLowerCase()}.`);
    }
    if (
      actor.role === 'Department Head' &&
      req.departmentId !== actor.departmentId
    ) {
      throw new Error('Department Heads can only confirm replacements for their own department.');
    }

    const candidates = evaluateCoverageCandidates({
      employees: db.employees,
      departments: db.departments,
      shifts: db.shifts,
      leaves: db.leaveRequests,
      workloads: db.workloadAssessments,
      settings: db.settings,
      targetDepartmentId: req.departmentId,
      requiredRole: req.requiredRole,
      requiredSpecialty: req.requiredSpecialty,
      date: req.date,
      startTime: req.startTime,
      endTime: req.endTime,
      hospitalName: db.settings.hospitalName,
    });
    const picked = candidates.find((c) => c.employee.id === candidateEmployeeId);
    if (!picked) throw new Error('Candidate not found.');
    if (!picked.eligible) {
      throw new Error(`Candidate is ineligible: ${picked.reasonSummary}`);
    }

    const nowIso = new Date().toISOString();
    let oldAssignee = 'Uncovered';
    let targetShift = req.shiftId
      ? db.shifts.find((s) => s.id === req.shiftId)
      : undefined;

    if (targetShift) {
      oldAssignee = targetShift.assignedEmployeeId ?? 'Uncovered';
      targetShift.assignedEmployeeId = picked.employee.id;
      targetShift.status = 'Scheduled';
      targetShift.updatedAt = nowIso;
      targetShift.notes = `Filled via Emergency Request (${req.reason})`;
    } else {
      targetShift = {
        id: `shift_filled_${Date.now()}`,
        departmentId: req.departmentId,
        date: req.date,
        shiftType: 'Morning',
        startTime: req.startTime,
        endTime: req.endTime,
        requiredRole: req.requiredRole,
        assignedEmployeeId: picked.employee.id,
        status: 'Scheduled',
        notes: `Emergency replacement confirmed: ${req.reason}`,
        createdByEmployeeId: actor.id,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.shifts.push(targetShift);
      req.shiftId = targetShift.id;
    }

    req.status = 'Filled';
    req.filledByEmployeeId = picked.employee.id;
    req.filledAt = nowIso;

    recalculateWorkloadsAndNotify(db);

    const deptName =
      db.departments.find((d) => d.id === req.departmentId)?.name ?? 'Department';

    pushNotification(
      db,
      picked.employee.id,
      'Important',
      'Emergency Replacement Shift Confirmed',
      `You have been confirmed for ${deptName} (${req.requiredRole}) on ${req.date}.`,
      '/shifts'
    );
    pushNotification(
      db,
      actor.id,
      'Important',
      'Emergency Coverage Confirmed',
      `${picked.employee.fullName} (${picked.employee.employeeId}) assigned to ${deptName} on ${req.date}.`,
      '/emergency'
    );

    appendAudit(
      db,
      actor,
      'EMERGENCY_REPLACEMENT_CONFIRMED',
      'EmergencyRequest',
      req.id,
      `Filled emergency request for ${deptName} on ${req.date}: old assignment=${oldAssignee}, new assignment=${picked.employee.fullName} (${picked.employee.employeeId}).`
    );

    persistDb(db);
    return clone(req);
  },
};

export const notificationService = {
  async listForCurrentUser(): Promise<NotificationItem[]> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);
    return clone(
      db.notifications
        .filter((n) => n.recipientEmployeeId === user.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    );
  },

  async markRead(id: string): Promise<void> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);
    const item = db.notifications.find(
      (n) => n.id === id && n.recipientEmployeeId === user.id
    );
    if (item) {
      item.read = true;
      persistDb(db);
    }
  },

  async markAllRead(): Promise<void> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);
    for (const n of db.notifications) {
      if (n.recipientEmployeeId === user.id) {
        n.read = true;
      }
    }
    persistDb(db);
  },
};

export const reviewAndFeedbackService = {
  async listSelfReviews(): Promise<SelfReview[]> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);
    return clone(
      db.selfReviews
        .filter((r) => r.employeeId === user.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    );
  },

  async submitSelfReview(payload: {
    rating: 1 | 2 | 3 | 4 | 5;
    comments: string;
    date: string;
  }): Promise<SelfReview> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);
    if (!payload.comments.trim()) {
      throw new Error('Please enter comments for your self-review.');
    }

    const review: SelfReview = {
      id: `sr_${Date.now()}`,
      employeeId: user.id,
      rating: payload.rating,
      comments: payload.comments.trim(),
      date: payload.date || getTodayIST(),
      createdAt: new Date().toISOString(),
    };
    db.selfReviews.unshift(review);
    persistDb(db);
    return clone(review);
  },

  async listPatientFeedback(): Promise<PatientFeedback[]> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);
    if (!canViewPatientFeedback(user.role)) {
      throw new Error(
        'Patient feedback is restricted to Hospital Admins, Duty Managers, and Department Heads.'
      );
    }
    let list = db.patientFeedback;
    if (user.role === 'Department Head') {
      list = list.filter((f) => f.departmentId === user.departmentId);
    }
    return clone([...list].sort((a, b) => b.date.localeCompare(a.date)));
  },

  async submitPatientFeedback(payload: {
    departmentId: string;
    rating: 1 | 2 | 3 | 4 | 5;
    comment: string;
    date: string;
  }): Promise<PatientFeedback> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);
    if (!canViewPatientFeedback(user.role)) {
      throw new Error('Unauthorised to log patient feedback.');
    }
    if (!payload.comment.trim()) {
      throw new Error('Feedback comment is required (do not include patient names).');
    }
    const item: PatientFeedback = {
      id: `pf_${Date.now()}`,
      departmentId: payload.departmentId,
      rating: payload.rating,
      comment: payload.comment.trim(),
      date: payload.date || getTodayIST(),
      createdAt: new Date().toISOString(),
    };
    db.patientFeedback.unshift(item);
    persistDb(db);
    return clone(item);
  },
};

export const reportService = {
  async getAuditLogs(): Promise<AuditLogEntry[]> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);
    if (!canViewAuditLog(user.role)) {
      throw new Error('Audit log is restricted to Hospital Admins.');
    }
    return clone(
      [...db.auditLogs].sort((a, b) => b.timestamp.localeCompare(a.timestamp))
    );
  },

  async getReportSnapshot(): Promise<{
    departments: Department[];
    employees: Employee[];
    shifts: Shift[];
    attendanceRecords: AttendanceRecord[];
    leaveRequests: LeaveRequest[];
    workloadAssessments: WorkloadAssessment[];
    emergencyRequests: EmergencyRequest[];
  }> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);
    if (!canViewReports(user.role)) {
      throw new Error('Unauthorised to access reports.');
    }
    const deptScope =
      user.role === 'Department Head' ? user.departmentId : null;

    const employees = db.employees
      .filter((e) => !deptScope || e.departmentId === deptScope)
      .map(sanitizeEmployeeForClient);
    const empIds = new Set(employees.map((e) => e.id));

    return clone({
      departments: db.departments.filter((d) => !deptScope || d.id === deptScope),
      employees,
      shifts: db.shifts.filter((s) => !deptScope || s.departmentId === deptScope),
      attendanceRecords: db.attendanceRecords.filter(
        (r) => !deptScope || r.departmentId === deptScope
      ),
      leaveRequests: db.leaveRequests
        .filter((l) => !deptScope || l.departmentId === deptScope)
        .map((l) =>
          canViewSickLeaveReason(user, l)
            ? l
            : { ...l, reason: '[Restricted]' }
        ),
      workloadAssessments: db.workloadAssessments.filter((w) =>
        empIds.has(w.employeeId)
      ),
      emergencyRequests: db.emergencyRequests.filter(
        (r) => !deptScope || r.departmentId === deptScope
      ),
    });
  },
};

export const settingsService = {
  async getSettings(): Promise<SystemSettings> {
    const db = await ensureDb();
    await requireSignedInUser(db);
    return clone(db.settings);
  },

  async updateSettings(
    patch: Partial<SystemSettings>
  ): Promise<SystemSettings> {
    const db = await ensureDb();
    const actor = await requireSignedInUser(db);
    if (!canEditHospitalSettings(actor.role)) {
      throw new Error('Only Hospital Admins can update hospital settings.');
    }

    if (patch.qrRefreshSeconds !== undefined) {
      if (patch.qrRefreshSeconds < 30 || patch.qrRefreshSeconds > 60) {
        throw new Error('QR refresh interval must be between 30 and 60 seconds.');
      }
    }
    if (patch.geofenceRadiusMeters !== undefined && patch.geofenceRadiusMeters < 20) {
      throw new Error('Geofence radius must be at least 20 metres.');
    }
    if (patch.maxGpsAccuracyMeters !== undefined && patch.maxGpsAccuracyMeters < 5) {
      throw new Error('Maximum GPS accuracy must be at least 5 metres.');
    }
    if (patch.minRestHours !== undefined && patch.minRestHours < 4) {
      throw new Error('Minimum rest hours must be at least 4 hours.');
    }
    if (patch.maxWeeklyHours !== undefined && patch.maxWeeklyHours < 20) {
      throw new Error('Maximum weekly hours must be at least 20 hours.');
    }
    if (patch.autoScheduleDefaults) {
      for (const row of patch.autoScheduleDefaults) {
        if (row.Morning < 0 || row.Evening < 0 || row.Night < 0) {
          throw new Error('Auto-schedule minimum staff counts cannot be negative.');
        }
      }
    }

    const oldHospitalName = db.settings.hospitalName;
    db.settings = {
      ...db.settings,
      ...patch,
      workloadWeights: patch.workloadWeights
        ? { ...db.settings.workloadWeights, ...patch.workloadWeights }
        : db.settings.workloadWeights,
      autoScheduleDefaults: patch.autoScheduleDefaults
        ? patch.autoScheduleDefaults.map((d) => ({ ...d }))
        : db.settings.autoScheduleDefaults,
      updatedAt: new Date().toISOString(),
    };

    if (patch.hospitalName && patch.hospitalName !== oldHospitalName) {
      for (const emp of db.employees) {
        emp.hospitalName = patch.hospitalName;
      }
    }

    recalculateWorkloadsAndNotify(db);

    appendAudit(
      db,
      actor,
      'SETTINGS_UPDATED',
      'SystemSettings',
      'settings',
      `Updated hospital configuration / rules / geofence / workload weights.`
    );
    persistDb(db);
    return clone(db.settings);
  },

  async resetPrototypeData(): Promise<void> {
    const db = await ensureDb();
    const actor = await requireSignedInUser(db);
    if (!canEditHospitalSettings(actor.role)) {
      throw new Error('Only Hospital Admins can reset prototype data.');
    }
    clearRawDb();
    const fresh = await buildSeedDatabase();
    dbCache = fresh;
    saveRawDb(JSON.stringify(fresh));
    // Re-save current admin session if still exists (CG033 always exists in seed)
    const admin = fresh.employees.find((e) => e.employeeId === actor.employeeId);
    saveSessionEmployeeId(admin?.id ?? 'emp_CG033');
  },
};

export const taraService = {
  async ask(query: string, language: 'en' | 'kn'): Promise<TaraReply> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);
    return runTaraQuery(query, language, user, db);
  },
};

export const dashboardService = {
  async getSnapshot(): Promise<{
    today: string;
    hospitalName: string;
    departments: Department[];
    employees: Employee[];
    shifts: Shift[];
    attendanceRecords: AttendanceRecord[];
    attendanceExceptions: AttendanceException[];
    leaveRequests: LeaveRequest[];
    workloadAssessments: WorkloadAssessment[];
    emergencyRequests: EmergencyRequest[];
    invitations: Invitation[];
    auditLogs: AuditLogEntry[];
    notifications: NotificationItem[];
  }> {
    const db = await ensureDb();
    const user = await requireSignedInUser(db);
    const today = getTodayIST();

    // Ensure workload is fresh on dashboard load
    recalculateWorkloadsAndNotify(db);
    persistDb(db);

    const isAdmin = user.role === 'Hospital Admin';
    const isDuty = user.role === 'Duty Manager';
    const isHead = user.role === 'Department Head';

    const scopedEmployees =
      isAdmin || isDuty
        ? db.employees.map(sanitizeEmployeeForClient)
        : isHead
        ? db.employees
            .filter((e) => e.departmentId === user.departmentId)
            .map(sanitizeEmployeeForClient)
        : [sanitizeEmployeeForClient(user)];

    const scopedEmpIds = new Set(scopedEmployees.map((e) => e.id));

    const scopedShifts =
      isAdmin || isDuty
        ? db.shifts
        : isHead
        ? db.shifts.filter((s) => s.departmentId === user.departmentId)
        : db.shifts.filter((s) => s.assignedEmployeeId === user.id);

    const scopedAttendance =
      isAdmin || isDuty
        ? db.attendanceRecords
        : isHead
        ? db.attendanceRecords.filter((r) => r.departmentId === user.departmentId)
        : db.attendanceRecords.filter((r) => r.employeeId === user.id);

    const scopedExceptions =
      isAdmin || isDuty
        ? db.attendanceExceptions
        : isHead
        ? db.attendanceExceptions.filter((e) => e.departmentId === user.departmentId)
        : db.attendanceExceptions.filter((e) => e.employeeId === user.id);

    const scopedLeaves = (
      isAdmin || isDuty
        ? db.leaveRequests
        : isHead
        ? db.leaveRequests.filter((l) => l.departmentId === user.departmentId)
        : db.leaveRequests.filter((l) => l.employeeId === user.id)
    ).map((l) =>
      canViewSickLeaveReason(user, l)
        ? l
        : { ...l, reason: '[Restricted]' }
    );

    const scopedEmergency =
      isAdmin || isDuty
        ? db.emergencyRequests
        : isHead
        ? db.emergencyRequests.filter((r) => r.departmentId === user.departmentId)
        : [];

    const scopedWorkloads =
      isAdmin || isDuty
        ? db.workloadAssessments
        : isHead
        ? db.workloadAssessments.filter((w) => scopedEmpIds.has(w.employeeId))
        : [];

    return clone({
      today,
      hospitalName: db.settings.hospitalName,
      departments: db.departments,
      employees: scopedEmployees,
      shifts: scopedShifts,
      attendanceRecords: scopedAttendance,
      attendanceExceptions: scopedExceptions,
      leaveRequests: scopedLeaves,
      workloadAssessments: scopedWorkloads,
      emergencyRequests: scopedEmergency,
      invitations: isAdmin ? db.invitations : [],
      auditLogs: isAdmin ? db.auditLogs.slice(0, 12) : [],
      notifications: db.notifications
        .filter((n) => n.recipientEmployeeId === user.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    });
  },
};

export function resetInMemoryCacheForTests(): void {
  dbCache = null;
  initPromise = null;
}
