export type Role =
  | 'Hospital Admin'
  | 'Duty Manager'
  | 'Department Head'
  | 'Doctor'
  | 'Nurse'
  | 'Allied Medical Staff'
  | 'Corporate/Operations Staff';

export type StaffGroup =
  | 'Doctors'
  | 'Nurses'
  | 'Allied Medical Staff'
  | 'Corporate/Operations';

export type EmploymentStatus = 'Active' | 'Inactive';
export type AccountStatus = 'Active' | 'Invited' | 'Disabled';

export type ShiftType = 'Morning' | 'Evening' | 'Night' | 'Corporate';
export type ShiftStatus = 'Scheduled' | 'Uncovered' | 'Cancelled' | 'Completed';

export type AttendanceStatus =
  | 'Verified'
  | 'Pending Review'
  | 'Rejected'
  | 'Failed Verification'
  | 'Approved by Exception';

export type AttendanceAction = 'Check-in' | 'Check-out';
export type GpsSource = 'device gps' | 'test location';

export type LeaveType = 'Planned Leave' | 'Sick Leave';
export type LeaveStatus = 'Pending' | 'Approved' | 'Rejected';

export type WorkloadCategory = 'Normal' | 'Watch' | 'High' | 'Insufficient data';

export type EmergencyStatus = 'Open' | 'Filled' | 'Cancelled';
export type InvitationStatus = 'Pending' | 'Expired' | 'Used' | 'Revoked';

export type NotificationTier = 'Urgent' | 'Important' | 'Routine';

export interface Employee {
  id: string;
  employeeId: string; // e.g. CG001
  fullName: string;
  email: string;
  phone: string;
  role: Role;
  staffGroup: StaffGroup;
  departmentId: string;
  specialty: string;
  hospitalName: string;
  employmentStatus: EmploymentStatus;
  accountStatus: AccountStatus;
  passwordHash: string;
  isSeeded?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Department {
  id: string;
  name: string;
  code: string;
  category: 'Clinical' | 'Allied' | 'Corporate & Support';
  headEmployeeId: string | null;
  description: string;
  isSeeded?: boolean;
}

export interface Invitation {
  id: string;
  token: string;
  fullName: string;
  email: string;
  role: Role;
  staffGroup: StaffGroup;
  departmentId: string;
  specialty: string;
  invitedByEmployeeId: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  revokedAt: string | null;
  isSeeded?: boolean;
}

export interface Shift {
  id: string;
  departmentId: string;
  date: string; // YYYY-MM-DD in Asia/Kolkata
  shiftType: ShiftType;
  startTime: string; // ISO timestamp
  endTime: string; // ISO timestamp
  requiredRole: Role;
  assignedEmployeeId: string | null;
  status: ShiftStatus;
  notes?: string;
  createdByEmployeeId: string;
  createdAt: string;
  updatedAt: string;
  isSeeded?: boolean;
}

export interface QrSession {
  id: string;
  tokenHash: string;
  hospitalName: string;
  attendancePoint: string;
  issuedAt: string;
  expiresAt: string;
  used: boolean;
  usedByEmployeeId?: string;
  usedAt?: string;
}

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  departmentId: string;
  shiftId: string | null;
  hospitalName: string;
  attendancePoint: string;
  action: AttendanceAction;
  checkInTime: string | null;
  checkOutTime: string | null;
  timestamp: string;
  date: string; // YYYY-MM-DD IST
  qrPassed: boolean;
  qrReason: string;
  gpsPassed: boolean;
  gpsReason: string;
  gpsDistanceMeters: number | null;
  gpsAccuracyMeters: number | null;
  gpsSource: GpsSource;
  status: AttendanceStatus;
  verificationMethod: 'QR Scan' | 'Upload QR' | 'Backup Code' | 'Seeded History';
  isSeeded?: boolean;
}

export interface AttendanceException {
  id: string;
  attendanceRecordId: string;
  employeeId: string;
  departmentId: string;
  date: string;
  requestedAt: string;
  reason: string;
  failureSummary: string;
  qrPassed: boolean;
  qrReason: string;
  gpsPassed: boolean;
  gpsReason: string;
  gpsDistanceMeters: number | null;
  gpsAccuracyMeters: number | null;
  gpsSource: GpsSource;
  status: 'Pending Review' | 'Approved by Exception' | 'Rejected';
  reviewedByEmployeeId: string | null;
  reviewedAt: string | null;
  reviewComment: string | null;
  isSeeded?: boolean;
}

export interface LeaveRequest {
  id: string;
  employeeId: string;
  departmentId: string;
  leaveType: LeaveType;
  urgent: boolean;
  startDate: string; // YYYY-MM-DD IST
  endDate: string; // YYYY-MM-DD IST
  reason: string;
  status: LeaveStatus;
  submittedAt: string;
  reviewedByEmployeeId: string | null;
  reviewedAt: string | null;
  reviewComment: string | null;
  replacementAssignedEmployeeId: string | null;
  isSeeded?: boolean;
}

export interface WorkloadFactor {
  key: string;
  label: string;
  observed: string;
  points: number;
}

export interface WorkloadAssessment {
  employeeId: string;
  score: number | null;
  category: WorkloadCategory;
  factors: WorkloadFactor[];
  calculatedAt: string;
  recommendationNote: string;
}

export interface EmergencyRequest {
  id: string;
  departmentId: string;
  requiredRole: Role;
  requiredSpecialty: string;
  date: string; // YYYY-MM-DD IST
  startTime: string; // ISO
  endTime: string; // ISO
  shiftId: string | null;
  reason: string;
  status: EmergencyStatus;
  createdByEmployeeId: string;
  createdAt: string;
  filledByEmployeeId: string | null;
  filledAt: string | null;
  isSeeded?: boolean;
}

export interface CandidateCheck {
  label: string;
  passed: boolean;
  detail: string;
}

export interface CoverageCandidate {
  employee: Employee;
  departmentName: string;
  eligible: boolean;
  workloadScore: number | null;
  workloadCategory: WorkloadCategory;
  weeklyHours: number;
  checks: CandidateCheck[];
  reasonSummary: string;
}

export interface NotificationItem {
  id: string;
  recipientEmployeeId: string;
  tier: NotificationTier;
  title: string;
  message: string;
  linkTo: string;
  read: boolean;
  createdAt: string;
  isSeeded?: boolean;
}

export interface AuditLogEntry {
  id: string;
  actorEmployeeId: string;
  actorName: string;
  actorRole: Role;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  details?: string;
  timestamp: string;
  isSeeded?: boolean;
}

export interface SelfReview {
  id: string;
  employeeId: string;
  rating: 1 | 2 | 3 | 4 | 5;
  comments: string;
  date: string;
  createdAt: string;
  isSeeded?: boolean;
}

export interface PatientFeedback {
  id: string;
  departmentId: string;
  rating: 1 | 2 | 3 | 4 | 5;
  comment: string;
  date: string;
  createdAt: string;
  isSeeded?: boolean;
}

export interface WorkloadWeights {
  consecutiveDaysThreshold: number; // default 3
  pointsPerExtraConsecutiveDay: number; // default 10
  pointsPerNightShift7d: number; // default 8
  pointsFor24hOver12h: number; // default 15
  pointsPerShortRestGap: number; // default 15
  pointsPerWeeklyHourOverMax: number; // default 2
  pointsForOvertimeAbovePeerAvg: number; // default 5
}

export type RosterShiftType = 'Morning' | 'Evening' | 'Night';
export type AutoScheduleRole = 'Doctor' | 'Nurse' | 'Allied Medical Staff';

export interface AutoScheduleRoleMinimum {
  role: AutoScheduleRole;
  Morning: number;
  Evening: number;
  Night: number;
}

export interface AutoScheduleDraftCell {
  key: string; // `${employeeId}::${date}`
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  employeeRole: Role;
  roleGroup: AutoScheduleRole;
  date: string;
  patternShift: RosterShiftType | 'Off';
  assignedShift: RosterShiftType | 'Off';
  requiredRole: Role;
  isCoverAssignment: boolean;
  isManualEdit: boolean;
  lockedExistingShiftId: string | null;
  note: string;
  coverReason: string | null;
}

export interface AutoScheduleCoverReason {
  id: string;
  date: string;
  shiftType: RosterShiftType;
  roleGroup: AutoScheduleRole;
  coverEmployeeId: string;
  coverEmployeeCode: string;
  coverEmployeeName: string;
  replacedEmployeeId: string | null;
  replacedEmployeeCode: string | null;
  replacedEmployeeName: string | null;
  failureSummary: string;
  reason: string;
}

export interface AutoScheduleUnfilledSlot {
  id: string;
  date: string;
  shiftType: RosterShiftType;
  roleGroup: AutoScheduleRole;
  reason: string;
  failedChecks: string[];
}

export interface AutoScheduleFairnessRow {
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  employeeRole: Role;
  roleGroup: AutoScheduleRole;
  totalShifts: number;
  nightShifts: number;
  weekendShifts: number;
  totalHours: number;
}

export interface AutoScheduleDraft {
  id: string;
  departmentId: string;
  departmentName: string;
  startDate: string;
  days: number;
  dates: string[];
  enabledShiftTypes: RosterShiftType[];
  minimums: AutoScheduleRoleMinimum[];
  replaceExisting: boolean;
  replacedShiftIds: string[];
  cells: AutoScheduleDraftCell[];
  coverReasons: AutoScheduleCoverReason[];
  unfilledSlots: AutoScheduleUnfilledSlot[];
  fairnessSummary: AutoScheduleFairnessRow[];
  generatedAt: string;
}

export interface SystemSettings {
  hospitalName: string;
  hospitalShortName: string;
  geofenceLat: number;
  geofenceLng: number;
  geofenceRadiusMeters: number;
  maxGpsAccuracyMeters: number;
  geofenceConfiguredByAdmin: boolean;
  qrRefreshSeconds: number;
  attendancePoints: string[];
  defaultAttendancePoint: string;
  minRestHours: number;
  maxWeeklyHours: number;
  workloadWeights: WorkloadWeights;
  autoScheduleDefaults: AutoScheduleRoleMinimum[];
  testToolsEnabled: boolean;
  testLocationMode: 'inside' | 'outside';
  updatedAt: string;
}

export interface TaraMessage {
  id: string;
  sender: 'user' | 'tara';
  language: 'en' | 'kn';
  text: string;
  timestamp: string;
  links?: { label: string; to: string }[];
}

export interface CareGridDatabase {
  version: number;
  settings: SystemSettings;
  departments: Department[];
  employees: Employee[];
  invitations: Invitation[];
  shifts: Shift[];
  qrSessions: QrSession[];
  attendanceRecords: AttendanceRecord[];
  attendanceExceptions: AttendanceException[];
  leaveRequests: LeaveRequest[];
  workloadAssessments: WorkloadAssessment[];
  emergencyRequests: EmergencyRequest[];
  notifications: NotificationItem[];
  auditLogs: AuditLogEntry[];
  selfReviews: SelfReview[];
  patientFeedback: PatientFeedback[];
}
