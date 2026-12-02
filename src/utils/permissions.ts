import type { Employee, LeaveRequest, Role } from '../types/caregrid';

export const ALL_ROLES: Role[] = [
  'Hospital Admin',
  'Duty Manager',
  'Department Head',
  'Doctor',
  'Nurse',
  'Allied Medical Staff',
  'Corporate/Operations Staff',
];

export const MANAGER_ROLES: Role[] = [
  'Hospital Admin',
  'Duty Manager',
  'Department Head',
];

export function isHospitalAdmin(role: Role): boolean {
  return role === 'Hospital Admin';
}

export function isDutyManager(role: Role): boolean {
  return role === 'Duty Manager';
}

export function isDepartmentHead(role: Role): boolean {
  return role === 'Department Head';
}

export function isManagerRole(role: Role): boolean {
  return MANAGER_ROLES.includes(role);
}

export function canAccessKioskQR(role: Role): boolean {
  return role === 'Hospital Admin' || role === 'Duty Manager';
}

export function canManageEmployees(role: Role): boolean {
  return role === 'Hospital Admin';
}

export function canViewDirectory(role: Role): boolean {
  return isManagerRole(role);
}

export function canManageInvitations(role: Role): boolean {
  return role === 'Hospital Admin';
}

export function canViewDepartments(role: Role): boolean {
  return isManagerRole(role);
}

export function canEditDepartments(role: Role): boolean {
  return role === 'Hospital Admin';
}

export function canManageShifts(role: Role): boolean {
  return role === 'Duty Manager' || role === 'Department Head';
}

export function canReviewLeave(role: Role): boolean {
  return role === 'Duty Manager' || role === 'Department Head';
}

export function canViewAttendanceRecords(role: Role): boolean {
  return isManagerRole(role);
}

export function canResolveExceptions(role: Role): boolean {
  return role === 'Duty Manager' || role === 'Department Head';
}

export function canViewWorkload(role: Role): boolean {
  return isManagerRole(role);
}

export function canManageEmergency(role: Role): boolean {
  return role === 'Duty Manager' || role === 'Department Head';
}

export function canViewPatientFeedback(role: Role): boolean {
  return isManagerRole(role);
}

export function canViewReports(role: Role): boolean {
  return role === 'Hospital Admin' || role === 'Duty Manager' || role === 'Department Head';
}

export function canViewAuditLog(role: Role): boolean {
  return role === 'Hospital Admin';
}

export function canEditHospitalSettings(role: Role): boolean {
  return role === 'Hospital Admin';
}

export function canViewSickLeaveReason(
  viewer: Employee,
  leave: LeaveRequest
): boolean {
  if (leave.leaveType !== 'Sick Leave') return true;
  // Sick-leave reason text: visible ONLY to the employee, the manager handling it (Duty Manager), and the relevant Department Head.
  // Hospital Admin must NEVER see sick-leave reason text.
  if (viewer.id === leave.employeeId) return true;
  if (viewer.role === 'Duty Manager') return true;
  if (viewer.role === 'Department Head' && viewer.departmentId === leave.departmentId) {
    return true;
  }
  return false;
}

export function canAccessRoute(role: Role, pathname: string): boolean {
  if (
    pathname === '/dashboard' ||
    pathname === '/attendance' ||
    pathname === '/shifts' ||
    pathname === '/leave' ||
    pathname === '/notifications' ||
    pathname === '/self-review' ||
    pathname === '/tara' ||
    pathname === '/settings' ||
    pathname === '/about' ||
    pathname === '/unauthorized'
  ) {
    return true;
  }

  if (pathname === '/employees/new') return canManageEmployees(role);
  if (pathname.startsWith('/employees')) return canViewDirectory(role);
  if (pathname.startsWith('/invitations')) return canManageInvitations(role);
  if (pathname.startsWith('/departments')) return canViewDepartments(role);
  if (pathname === '/shifts/auto-schedule') return canManageShifts(role);
  if (pathname === '/attendance/qr') return canAccessKioskQR(role);
  if (pathname === '/attendance/records') return canViewAttendanceRecords(role);
  if (pathname === '/attendance/exceptions') return isManagerRole(role);
  if (pathname.startsWith('/workload')) return canViewWorkload(role);
  if (pathname.startsWith('/emergency')) return isManagerRole(role);
  if (pathname.startsWith('/patient-feedback')) return canViewPatientFeedback(role);
  if (pathname.startsWith('/reports')) return canViewReports(role);
  if (pathname.startsWith('/audit-log')) return canViewAuditLog(role);

  return true;
}
