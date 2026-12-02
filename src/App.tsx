import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider } from './context/AppContext';
import { AppLayout } from './components/AppLayout';
import { ProtectedRoute } from './components/ProtectedRoute';
import { ToastContainer } from './components/ToastContainer';

import { LoginPage } from './pages/LoginPage';
import { AcceptInvitePage } from './pages/AcceptInvitePage';
import { UnauthorizedPage } from './pages/UnauthorizedPage';
import { DashboardPage } from './pages/DashboardPage';
import { EmployeesPage } from './pages/EmployeesPage';
import { EmployeeFormPage } from './pages/EmployeeFormPage';
import { EmployeeDetailPage } from './pages/EmployeeDetailPage';
import { InvitationsPage } from './pages/InvitationsPage';
import { DepartmentsPage } from './pages/DepartmentsPage';
import { DepartmentDetailPage } from './pages/DepartmentDetailPage';
import { ShiftsPage } from './pages/ShiftsPage';
import { AutoSchedulePage } from './pages/AutoSchedulePage';
import { AttendanceScannerPage } from './pages/AttendanceScannerPage';
import { AttendanceKioskPage } from './pages/AttendanceKioskPage';
import { AttendanceRecordsPage } from './pages/AttendanceRecordsPage';
import { AttendanceExceptionsPage } from './pages/AttendanceExceptionsPage';
import { LeavePage } from './pages/LeavePage';
import { WorkloadPage } from './pages/WorkloadPage';
import { EmergencyPage } from './pages/EmergencyPage';
import { EmergencyCandidatesPage } from './pages/EmergencyCandidatesPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { SelfReviewPage } from './pages/SelfReviewPage';
import { PatientFeedbackPage } from './pages/PatientFeedbackPage';
import { ReportsPage } from './pages/ReportsPage';
import { AuditLogPage } from './pages/AuditLogPage';
import { TaraPage } from './pages/TaraPage';
import { SettingsPage } from './pages/SettingsPage';
import { AboutPage } from './pages/AboutPage';

function ProtectedAppPage({ children }: { children: React.ReactNode }) {
  return (
    <ProtectedRoute>
      <AppLayout>{children}</AppLayout>
    </ProtectedRoute>
  );
}

export default function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <ToastContainer />
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/invite/:token" element={<AcceptInvitePage />} />

          <Route
            path="/dashboard"
            element={
              <ProtectedAppPage>
                <DashboardPage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/employees"
            element={
              <ProtectedAppPage>
                <EmployeesPage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/employees/new"
            element={
              <ProtectedAppPage>
                <EmployeeFormPage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/employees/:id"
            element={
              <ProtectedAppPage>
                <EmployeeDetailPage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/invitations"
            element={
              <ProtectedAppPage>
                <InvitationsPage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/departments"
            element={
              <ProtectedAppPage>
                <DepartmentsPage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/departments/:id"
            element={
              <ProtectedAppPage>
                <DepartmentDetailPage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/shifts"
            element={
              <ProtectedAppPage>
                <ShiftsPage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/shifts/auto-schedule"
            element={
              <ProtectedAppPage>
                <AutoSchedulePage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/attendance"
            element={
              <ProtectedAppPage>
                <AttendanceScannerPage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/attendance/qr"
            element={
              <ProtectedAppPage>
                <AttendanceKioskPage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/attendance/records"
            element={
              <ProtectedAppPage>
                <AttendanceRecordsPage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/attendance/exceptions"
            element={
              <ProtectedAppPage>
                <AttendanceExceptionsPage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/leave"
            element={
              <ProtectedAppPage>
                <LeavePage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/workload"
            element={
              <ProtectedAppPage>
                <WorkloadPage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/emergency"
            element={
              <ProtectedAppPage>
                <EmergencyPage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/emergency/:id/candidates"
            element={
              <ProtectedAppPage>
                <EmergencyCandidatesPage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/notifications"
            element={
              <ProtectedAppPage>
                <NotificationsPage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/self-review"
            element={
              <ProtectedAppPage>
                <SelfReviewPage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/patient-feedback"
            element={
              <ProtectedAppPage>
                <PatientFeedbackPage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/reports"
            element={
              <ProtectedAppPage>
                <ReportsPage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/audit-log"
            element={
              <ProtectedAppPage>
                <AuditLogPage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/tara"
            element={
              <ProtectedAppPage>
                <TaraPage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/settings"
            element={
              <ProtectedAppPage>
                <SettingsPage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/about"
            element={
              <ProtectedAppPage>
                <AboutPage />
              </ProtectedAppPage>
            }
          />
          <Route
            path="/unauthorized"
            element={
              <ProtectedAppPage>
                <UnauthorizedPage />
              </ProtectedAppPage>
            }
          />

          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </BrowserRouter>
    </AppProvider>
  );
}
