import type { CareGridDatabase, Employee } from '../types/caregrid';
import { evaluateCoverageCandidates } from './emergencyRules';
import { isHospitalAdmin, isManagerRole } from './permissions';
import { formatISTDate, formatISTTime, getTodayIST } from './time';

export interface TaraReply {
  text: string;
  links?: { label: string; to: string }[];
}

export function runTaraQuery(
  rawQuery: string,
  language: 'en' | 'kn',
  currentUser: Employee,
  db: CareGridDatabase
): TaraReply {
  const q = rawQuery.trim().toLowerCase();
  const today = getTodayIST();
  const deptMap = new Map(db.departments.map((d) => [d.id, d.name]));

  if (!q) {
    return {
      text:
        language === 'kn'
          ? 'ದಯವಿಟ್ಟು ಪ್ರಶ್ನೆ ಅಥವಾ ಆದೇಶವನ್ನು ಟೈಪ್ ಮಾಡಿ.'
          : 'Please type a question or command so I can check the hospital records.',
    };
  }

  // 1. My attendance / ನನ್ನ ಹಾಜರಾತಿ
  if (
    (q.includes('my attendance') ||
      q.includes('ನನ್ನ ಹಾಜರಾತಿ') ||
      (q.includes('attendance') &&
        !q.includes('department') &&
        !q.includes('hospital') &&
        !q.includes('ವಿಭಾಗ'))) &&
    !q.includes('department')
  ) {
    const myRecords = db.attendanceRecords
      .filter((r) => r.employeeId === currentUser.id)
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));

    const todayRec = myRecords.find((r) => r.date === today);
    const latest = myRecords[0];
    const verifiedCount = myRecords.filter(
      (r) => r.status === 'Verified' || r.status === 'Approved by Exception'
    ).length;

    if (language === 'kn') {
      const todayLine = todayRec
        ? `ಇಂದು (${formatISTDate(today)}): ${todayRec.action} — ${todayRec.status} (${formatISTTime(todayRec.timestamp)}).`
        : `ಇಂದು (${formatISTDate(today)}) ಯಾವುದೇ ಹಾಜರಾತಿ ದಾಖಲಾಗಿಲ್ಲ.`;
      const latestLine = latest
        ? `ಕೊನೆಯ ದಾಖಲೆ: ${formatISTDate(latest.date)} (${latest.status}). ಒಟ್ಟು ದೃಢೀಕೃತ ದಾಖಲೆಗಳು: ${verifiedCount}.`
        : 'ಇನ್ನೂ ಯಾವುದೇ ಹಾಜರಾತಿ ದಾಖಲೆಗಳಿಲ್ಲ.';
      return {
        text: `${currentUser.fullName} ಅವರ ಹಾಜರಾತಿ ಮಾಹಿತಿ: ${todayLine} ${latestLine}`,
        links: [{ label: 'ಹಾಜರಾತಿ ಸ್ಕ್ಯಾನರ್ ತೆರೆಯಿರಿ', to: '/attendance' }],
      };
    }

    const todayLine = todayRec
      ? `Today (${formatISTDate(today)}): ${todayRec.action} at ${formatISTTime(todayRec.timestamp)} (${todayRec.status}).`
      : `No attendance event recorded yet for today (${formatISTDate(today)}).`;
    return {
      text: `${currentUser.fullName} (${currentUser.employeeId}): ${todayLine} Total verified/approved records in history: ${verifiedCount}.`,
      links: [{ label: 'Open Attendance', to: '/attendance' }],
    };
  }

  // 2. Next shift / ಮುಂದಿನ ಡ್ಯೂಟಿ
  if (
    q.includes('next shift') ||
    q.includes('my shift') ||
    q.includes('ಮುಂದಿನ ಡ್ಯೂಟಿ') ||
    q.includes('ಡ್ಯೂಟಿ ಯಾವಾಗ')
  ) {
    const nowMs = Date.now();
    const upcoming = db.shifts
      .filter(
        (s) =>
          s.assignedEmployeeId === currentUser.id &&
          s.status === 'Scheduled' &&
          new Date(s.endTime).getTime() >= nowMs
      )
      .sort((a, b) => a.startTime.localeCompare(b.startTime));

    const next = upcoming[0];
    if (!next) {
      return {
        text:
          language === 'kn'
            ? 'ಮುಂದಿನ ದಿನಗಳಲ್ಲಿ ನಿಮಗೆ ಯಾವುದೇ ನಿಗದಿತ ಡ್ಯೂಟಿ ಕಂಡುಬಂದಿಲ್ಲ.'
            : 'You have no upcoming scheduled shifts on the roster.',
        links: [{ label: language === 'kn' ? 'ಡ್ಯೂಟಿ ವೇಳಾಪಟ್ಟಿ' : 'View Shifts', to: '/shifts' }],
      };
    }

    const deptName = deptMap.get(next.departmentId) ?? 'Department';
    if (language === 'kn') {
      return {
        text: `ನಿಮ್ಮ ಮುಂದಿನ ಡ್ಯೂಟಿ: ${formatISTDate(next.date)} (${next.shiftType}), ಸಮಯ ${formatISTTime(next.startTime)} – ${formatISTTime(next.endTime)}, ವಿಭಾಗ: ${deptName}.`,
        links: [{ label: 'ಡ್ಯೂಟಿ ವಿವರಗಳನ್ನು ನೋಡಿ', to: '/shifts' }],
      };
    }
    return {
      text: `Your next shift is ${next.shiftType} on ${formatISTDate(next.date)} (${formatISTTime(next.startTime)} – ${formatISTTime(next.endTime)}) in ${deptName}.`,
      links: [{ label: 'View Shifts', to: '/shifts' }],
    };
  }

  // 3. Latest notifications / ಹೊಸ ಸೂಚನೆಗಳು
  if (
    q.includes('notification') ||
    q.includes('ಸೂಚನೆ')
  ) {
    const myNotifs = db.notifications
      .filter((n) => n.recipientEmployeeId === currentUser.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const unread = myNotifs.filter((n) => !n.read);

    if (myNotifs.length === 0) {
      return {
        text:
          language === 'kn'
            ? 'ನಿಮಗೆ ಯಾವುದೇ ಸೂಚನೆಗಳಿಲ್ಲ.'
            : 'You have no notifications right now.',
        links: [{ label: language === 'kn' ? 'ಸೂಚನೆಗಳು' : 'Notifications', to: '/notifications' }],
      };
    }

    const topItems = myNotifs
      .slice(0, 3)
      .map((n, idx) => `${idx + 1}. [${n.tier}] ${n.title}: ${n.message}`)
      .join(' ');

    if (language === 'kn') {
      return {
        text: `ನಿಮ್ಮ ಬಳಿ ${unread.length} ಓದದ ಸೂಚನೆಗಳಿವೆ (ಒಟ್ಟು ${myNotifs.length}). ಇತ್ತೀಚಿನವು: ${topItems}`,
        links: [{ label: 'ಎಲ್ಲಾ ಸೂಚನೆಗಳನ್ನು ತೆರೆಯಿರಿ', to: '/notifications' }],
      };
    }
    return {
      text: `You have ${unread.length} unread notification(s) (${myNotifs.length} total). Latest: ${topItems}`,
      links: [{ label: 'Open Notifications', to: '/notifications' }],
    };
  }

  // 4. Today's department attendance / ಇಂದಿನ ವಿಭಾಗದ ಹಾಜರಾತಿ
  if (
    q.includes('department attendance') ||
    q.includes('ವಿಭಾಗದ ಹಾಜರಾತಿ') ||
    (q.includes('department') && q.includes('attendance'))
  ) {
    if (!isManagerRole(currentUser.role)) {
      return {
        text:
          language === 'kn'
            ? 'ಕ್ಷಮಿಸಿ, ವಿಭಾಗದ ಹಾಜರಾತಿ ವರದಿ ವ್ಯವಸ್ಥಾಪಕರು ಮತ್ತು ವಿಭಾಗದ ಮುಖ್ಯಸ್ಥರಿಗೆ ಮಾತ್ರ ಲಭ್ಯವಿದೆ.'
            : 'Department-wide attendance is restricted to Duty Managers, Department Heads, and Hospital Admins.',
      };
    }

    const targetDeptId =
      currentUser.role === 'Department Head'
        ? currentUser.departmentId
        : currentUser.departmentId;
    const deptName = deptMap.get(targetDeptId) ?? 'Department';

    const deptStaff = db.employees.filter(
      (e) =>
        e.employmentStatus === 'Active' &&
        (currentUser.role === 'Department Head'
          ? e.departmentId === targetDeptId
          : true)
    );
    const staffIds = new Set(deptStaff.map((e) => e.id));
    const todayRecords = db.attendanceRecords.filter(
      (r) =>
        r.date === today &&
        staffIds.has(r.employeeId) &&
        (r.status === 'Verified' || r.status === 'Approved by Exception')
    );
    const presentIds = new Set(todayRecords.map((r) => r.employeeId));
    const todayScheduled = db.shifts.filter(
      (s) =>
        s.date === today &&
        s.status === 'Scheduled' &&
        s.assignedEmployeeId &&
        staffIds.has(s.assignedEmployeeId)
    );

    const scopeLabel =
      currentUser.role === 'Department Head'
        ? `${deptName} department`
        : 'all departments (Duty/Admin scope)';

    if (language === 'kn') {
      return {
        text: `ಇಂದಿನ (${formatISTDate(today)}) ಹಾಜರಾತಿ ಸಾರಾಂಶ: ಒಟ್ಟು ಸಕ್ರಿಯ ಸಿಬ್ಬಂದಿ ${deptStaff.length}, ನಿಗದಿತ ಡ್ಯೂಟಿಗಳು ${todayScheduled.length}, ಹಾಜರಾದವರು ${presentIds.size}.`,
        links: [{ label: 'ಹಾಜರಾತಿ ದಾಖಲೆಗಳು', to: '/attendance/records' }],
      };
    }
    return {
      text: `Today (${formatISTDate(today)}) for ${scopeLabel}: ${presentIds.size} staff checked in out of ${todayScheduled.length} scheduled shifts (${deptStaff.length} active staff total).`,
      links: [{ label: 'View Attendance Records', to: '/attendance/records' }],
    };
  }

  // 5. Find available nurse for Emergency / ತುರ್ತು ವಿಭಾಗಕ್ಕೆ ಲಭ್ಯವಿರುವ ನರ್ಸ್ ಹುಡುಕು
  if (
    (q.includes('nurse') && q.includes('emergency')) ||
    (q.includes('ನರ್ಸ್') && (q.includes('ತುರ್ತು') || q.includes('ಹುಡುಕು')))
  ) {
    if (!isManagerRole(currentUser.role)) {
      return {
        text:
          language === 'kn'
            ? 'ಕ್ಷಮಿಸಿ, ತುರ್ತು ಸಿಬ್ಬಂದಿ ಹುಡುಕಾಟ ವ್ಯವಸ್ಥಾಪಕರಿಗೆ ಮಾತ್ರ ಲಭ್ಯವಿದೆ.'
            : 'Finding replacement candidates is available to Duty Managers, Department Heads, and Hospital Admins only.',
      };
    }

    const emergencyDept = db.departments.find((d) => d.name === 'Emergency');
    const openReq = db.emergencyRequests.find(
      (r) => r.status === 'Open' && (!emergencyDept || r.departmentId === emergencyDept.id)
    );

    if (!openReq || !emergencyDept) {
      return {
        text:
          language === 'kn'
            ? 'ತುರ್ತು ವಿಭಾಗಕ್ಕೆ ಸದ್ಯಕ್ಕೆ ಯಾವುದೇ ತೆರೆದ ಬದಲಿ ವಿನಂತಿ ಇಲ್ಲ.'
            : 'There is currently no open emergency replacement request for Emergency.',
        links: [{ label: language === 'kn' ? 'ತುರ್ತು ಸಿಬ್ಬಂದಿ' : 'Emergency Staffing', to: '/emergency' }],
      };
    }

    const candidates = evaluateCoverageCandidates({
      employees: db.employees,
      departments: db.departments,
      shifts: db.shifts,
      leaves: db.leaveRequests,
      workloads: db.workloadAssessments,
      settings: db.settings,
      targetDepartmentId: openReq.departmentId,
      requiredRole: openReq.requiredRole,
      requiredSpecialty: openReq.requiredSpecialty,
      date: openReq.date,
      startTime: openReq.startTime,
      endTime: openReq.endTime,
      hospitalName: db.settings.hospitalName,
    });

    const eligible = candidates.filter((c) => c.eligible);
    const topNames = eligible
      .slice(0, 3)
      .map(
        (c) =>
          `${c.employee.fullName} (${c.employee.employeeId}, workload: ${
            c.workloadScore ?? 'N/A'
          })`
      )
      .join(', ');

    if (language === 'kn') {
      return {
        text:
          eligible.length > 0
            ? `ತುರ್ತು ವಿಭಾಗದ (${formatISTDate(openReq.date)}) ವಿನಂತಿಗೆ ${eligible.length} ಅರ್ಹ ನರ್ಸ್ ಲಭ್ಯವಿದ್ದಾರೆ: ${topNames}. ನಿಯೋಜನೆಯನ್ನು ದೃಢೀಕರಿಸಲು ಕೆಳಗಿನ ಲಿಂಕ್ ತೆರೆಯಿರಿ (TARA ಸ್ವತಃ ಬದಲಾವಣೆ ಮಾಡುವುದಿಲ್ಲ).`
            : 'ಸದ್ಯಕ್ಕೆ ಯಾವುದೇ ಅರ್ಹ ನರ್ಸ್ ಲಭ್ಯವಿಲ್ಲ.',
        links: [
          {
            label: 'ಅಭ್ಯರ್ಥಿಗಳನ್ನು ಪರಿಶೀಲಿಸಿ ಮತ್ತು ದೃಢೀಕರಿಸಿ',
            to: `/emergency/${openReq.id}/candidates`,
          },
        ],
      };
    }

    return {
      text:
        eligible.length > 0
          ? `Found ${eligible.length} eligible nurse candidate(s) for Emergency on ${formatISTDate(
              openReq.date
            )}: ${topNames}. Review checks and confirm the replacement on the Candidates screen (nothing changes until you confirm).`
          : `No eligible nurses passed all safety checks for the open Emergency request on ${formatISTDate(
              openReq.date
            )}.`,
      links: [
        {
          label: 'Review & Confirm Candidates',
          to: `/emergency/${openReq.id}/candidates`,
        },
      ],
    };
  }

  // 6. Who is at risk of fatigue today?
  if (
    q.includes('fatigue') ||
    q.includes('workload') ||
    q.includes('ಆಯಾಸ') ||
    q.includes('ಕೆಲಸದ ಹೊರೆ')
  ) {
    if (!isManagerRole(currentUser.role)) {
      return {
        text:
          language === 'kn'
            ? 'ಕ್ಷಮಿಸಿ, ಸಿಬ್ಬಂದಿ ಕೆಲಸದ ಹೊರೆ ಮಾಹಿತಿ ವ್ಯವಸ್ಥಾಪಕರಿಗೆ ಮಾತ್ರ ಲಭ್ಯವಿದೆ.'
            : 'Team workload assessments are restricted to Duty Managers, Department Heads, and Hospital Admins.',
      };
    }

    const empMap = new Map(db.employees.map((e) => [e.id, e]));
    const scoped = db.workloadAssessments
      .filter((w) => {
        const emp = empMap.get(w.employeeId);
        if (!emp) return false;
        if (
          currentUser.role === 'Department Head' &&
          emp.departmentId !== currentUser.departmentId
        ) {
          return false;
        }
        return w.category === 'High' || w.category === 'Watch';
      })
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));

    if (scoped.length === 0) {
      return {
        text:
          language === 'kn'
            ? 'ಪ್ರಸ್ತುತ ಯಾವುದೇ ಸಿಬ್ಬಂದಿ Watch ಅಥವಾ High ಕೆಲಸದ ಹೊರೆ ವರ್ಗದಲ್ಲಿಲ್ಲ.'
            : 'No staff in your scope are currently in the Watch or High workload exposure categories.',
        links: [{ label: language === 'kn' ? 'ಕೆಲಸದ ಹೊರೆ' : 'Workload Page', to: '/workload' }],
      };
    }

    const summary = scoped
      .slice(0, 4)
      .map((w) => {
        const emp = empMap.get(w.employeeId);
        const dept = emp ? deptMap.get(emp.departmentId) : '';
        return `${emp?.fullName} (${dept}, score ${w.score} · ${w.category})`;
      })
      .join('; ');

    if (language === 'kn') {
      return {
        text: `ಕೆಲಸದ ಹೊರೆ ಸೂಚಕ (ಯೋಜನಾ ನೆರವು ಮಾತ್ರ): ${summary}.`,
        links: [{ label: 'ಕೆಲಸದ ಹೊರೆ ವಿವರಗಳು', to: '/workload' }],
      };
    }
    return {
      text: `Workload exposure alerts (planning aid only): ${summary}. Open the Workload page to review contributing factors.`,
      links: [{ label: 'Open Workload', to: '/workload' }],
    };
  }

  // 7. Hospital staffing overview / ಆಸ್ಪತ್ರೆಯ ಸಿಬ್ಬಂದಿ ಸ್ಥಿತಿಯನ್ನು ತೋರಿಸು
  if (
    q.includes('staffing overview') ||
    q.includes('hospital staffing') ||
    q.includes('ಆಸ್ಪತ್ರೆಯ ಸಿಬ್ಬಂದಿ') ||
    q.includes('ಸಿಬ್ಬಂದಿ ಸ್ಥಿತಿ')
  ) {
    if (!isHospitalAdmin(currentUser.role) && currentUser.role !== 'Duty Manager') {
      return {
        text:
          language === 'kn'
            ? 'ಕ್ಷಮಿಸಿ, ಸಂಪೂರ್ಣ ಆಸ್ಪತ್ರೆಯ ಸಿಬ್ಬಂದಿ ಸ್ಥಿತಿ ಆಸ್ಪತ್ರೆ ಆಡಳಿತಾಧಿಕಾರಿ ಮತ್ತು ಡ್ಯೂಟಿ ಮ್ಯಾನೇಜರ್‌ಗೆ ಮಾತ್ರ ಲಭ್ಯವಿದೆ.'
            : 'The hospital-wide staffing overview is restricted to Hospital Admins and Duty Managers.',
      };
    }

    const activeStaff = db.employees.filter(
      (e) => e.employmentStatus === 'Active'
    ).length;
    const todayShifts = db.shifts.filter((s) => s.date === today);
    const uncovered = todayShifts.filter((s) => s.status === 'Uncovered').length;
    const openEmerg = db.emergencyRequests.filter(
      (r) => r.status === 'Open'
    ).length;
    const pendingLeave = db.leaveRequests.filter(
      (l) => l.status === 'Pending'
    ).length;
    const presentToday = new Set(
      db.attendanceRecords
        .filter(
          (r) =>
            r.date === today &&
            (r.status === 'Verified' || r.status === 'Approved by Exception')
        )
        .map((r) => r.employeeId)
    ).size;

    if (language === 'kn') {
      return {
        text: `${db.settings.hospitalName} ಸ್ಥಿತಿಗತಿ: ${db.departments.length} ವಿಭಾಗಗಳು, ${activeStaff} ಸಕ್ರಿಯ ಸಿಬ್ಬಂದಿ, ಇಂದು ${presentToday} ಹಾಜರಾಗಿದ್ದಾರೆ, ${todayShifts.length} ಡ್ಯೂಟಿಗಳು (${uncovered} ಖಾಲಿ), ${pendingLeave} ಬಾಕಿ ರಜೆ ವಿನಂತಿಗಳು, ${openEmerg} ತೆರೆದ ತುರ್ತು ವಿನಂತಿಗಳು.`,
        links: [{ label: 'ಡ್ಯಾಶ್‌ಬೋರ್ಡ್', to: '/dashboard' }],
      };
    }
    return {
      text: `${db.settings.hospitalName} overview: ${db.departments.length} departments, ${activeStaff} active employees, ${presentToday} checked in today across ${todayShifts.length} shifts (${uncovered} uncovered), ${pendingLeave} pending leave request(s), and ${openEmerg} open emergency request(s).`,
      links: [{ label: 'Open Dashboard', to: '/dashboard' }],
    };
  }

  // Fallback: cannot answer reliably
  if (language === 'kn') {
    return {
      text: 'ಕ್ಷಮಿಸಿ, ಈ ಪ್ರಶ್ನೆಗೆ ನನ್ನಲ್ಲಿರುವ ಆಸ್ಪತ್ರೆ ದಾಖಲೆಗಳಿಂದ ಉತ್ತರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ. ನೀವು ಹಾಜರಾತಿ, ಮುಂದಿನ ಡ್ಯೂಟಿ, ಹೊಸ ಸೂಚನೆಗಳು, ವಿಭಾಗದ ಹಾಜರಾತಿ, ತುರ್ತು ನರ್ಸ್ ಹುಡುಕಾಟ ಅಥವಾ ಆಸ್ಪತ್ರೆಯ ಸಿಬ್ಬಂದಿ ಸ್ಥಿತಿಯನ್ನು ಕೇಳಬಹುದು.',
    };
  }
  return {
    text: 'I can only answer using CareGrid records authorised for your role. Try asking: "Show my attendance", "When is my next shift?", "Read my latest notifications", or (for managers) "Show today\'s department attendance", "Find an available nurse for the emergency department", "Who is at risk of fatigue today?", or "Show the hospital staffing overview".',
  };
}
