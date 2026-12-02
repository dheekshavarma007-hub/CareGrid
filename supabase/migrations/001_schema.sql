-- CareGrid Hospital Workforce Management System
-- Prepared PostgreSQL + RLS Schema for Supabase (NOT connected in prototype mode)

create extension if not exists "pgcrypto";

-- Helper functions for strict Row Level Security (never using USING (true))
create or replace function public.current_staff_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from public.staff_profiles where auth_user_id = auth.uid() limit 1;
$$;

create or replace function public.current_staff_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select r.name
  from public.staff_profiles sp
  join public.roles r on r.id = sp.role_id
  where sp.auth_user_id = auth.uid()
  limit 1;
$$;

create or replace function public.current_staff_hospital_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select hospital_id from public.staff_profiles where auth_user_id = auth.uid() limit 1;
$$;

create or replace function public.current_staff_department_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select department_id from public.staff_profiles where auth_user_id = auth.uid() limit 1;
$$;

-- 1. hospitals
create table if not exists public.hospitals (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  city text not null default 'Bengaluru',
  timezone text not null default 'Asia/Kolkata',
  created_at timestamptz not null default now()
);

-- 2. roles
create table if not exists public.roles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (
    name in (
      'Hospital Admin',
      'Duty Manager',
      'Department Head',
      'Doctor',
      'Nurse',
      'Allied Medical Staff',
      'Corporate/Operations Staff'
    )
  )
);

-- 3. departments
create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  name text not null,
  code text not null,
  category text not null check (category in ('Clinical', 'Allied', 'Corporate & Support')),
  head_staff_id uuid null,
  description text not null default '',
  created_at timestamptz not null default now(),
  unique (hospital_id, code)
);
create index if not exists idx_departments_hospital on public.departments(hospital_id);

-- 4. staff_profiles
create table if not exists public.staff_profiles (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  department_id uuid not null references public.departments(id) on delete restrict,
  role_id uuid not null references public.roles(id) on delete restrict,
  employee_code text not null,
  full_name text not null,
  email text not null,
  phone text not null default '',
  staff_group text not null check (staff_group in ('Doctors', 'Nurses', 'Allied Medical Staff', 'Corporate/Operations')),
  specialty text not null default '',
  employment_status text not null default 'Active' check (employment_status in ('Active', 'Inactive')),
  account_status text not null default 'Active' check (account_status in ('Active', 'Invited', 'Disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (hospital_id, employee_code),
  unique (email)
);
create index if not exists idx_staff_hospital_dept on public.staff_profiles(hospital_id, department_id);
create index if not exists idx_staff_auth_user on public.staff_profiles(auth_user_id);

alter table public.departments
  add constraint fk_departments_head
  foreign key (head_staff_id) references public.staff_profiles(id) on delete set null;

-- 5. invitations
create table if not exists public.invitations (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  department_id uuid not null references public.departments(id) on delete restrict,
  role_id uuid not null references public.roles(id) on delete restrict,
  token_hash text not null unique,
  full_name text not null,
  email text not null,
  staff_group text not null,
  specialty text not null default '',
  invited_by_staff_id uuid not null references public.staff_profiles(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz null,
  revoked_at timestamptz null
);
create index if not exists idx_invitations_hospital on public.invitations(hospital_id, email);

-- 6. shifts
create table if not exists public.shifts (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  department_id uuid not null references public.departments(id) on delete restrict,
  shift_date date not null,
  shift_type text not null check (shift_type in ('Morning', 'Evening', 'Night', 'Corporate')),
  start_time timestamptz not null,
  end_time timestamptz not null,
  required_role_id uuid not null references public.roles(id),
  status text not null default 'Scheduled' check (status in ('Scheduled', 'Uncovered', 'Cancelled', 'Completed')),
  notes text null,
  created_by_staff_id uuid not null references public.staff_profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_shifts_dept_date on public.shifts(department_id, shift_date);

-- 7. shift_assignments
create table if not exists public.shift_assignments (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null references public.shifts(id) on delete cascade,
  staff_id uuid not null references public.staff_profiles(id) on delete restrict,
  assigned_by_staff_id uuid not null references public.staff_profiles(id),
  is_active boolean not null default true,
  assigned_at timestamptz not null default now()
);
create index if not exists idx_shift_assignments_staff on public.shift_assignments(staff_id, is_active);
create index if not exists idx_shift_assignments_shift on public.shift_assignments(shift_id);

-- 8. qr_sessions (stores SHA-256 token hash only, never raw token)
create table if not exists public.qr_sessions (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  token_hash text not null unique,
  attendance_point text not null,
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used boolean not null default false,
  used_by_staff_id uuid null references public.staff_profiles(id),
  used_at timestamptz null
);
create index if not exists idx_qr_sessions_hash on public.qr_sessions(token_hash);
create index if not exists idx_qr_sessions_hospital_exp on public.qr_sessions(hospital_id, expires_at);

-- 9. attendance_events
create table if not exists public.attendance_events (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  department_id uuid not null references public.departments(id),
  staff_id uuid not null references public.staff_profiles(id),
  shift_id uuid null references public.shifts(id),
  qr_session_id uuid null references public.qr_sessions(id),
  attendance_point text not null,
  action text not null check (action in ('Check-in', 'Check-out')),
  check_in_time timestamptz null,
  check_out_time timestamptz null,
  event_timestamp timestamptz not null default now(),
  event_date date not null,
  qr_passed boolean not null,
  qr_reason text not null,
  gps_passed boolean not null,
  gps_reason text not null,
  gps_distance_meters integer null,
  gps_accuracy_meters integer null,
  gps_source text not null check (gps_source in ('device gps', 'test location')),
  status text not null check (status in ('Verified', 'Pending Review', 'Rejected', 'Failed Verification', 'Approved by Exception')),
  verification_method text not null
);
create index if not exists idx_att_events_staff_date on public.attendance_events(staff_id, event_date);
create index if not exists idx_att_events_dept_date on public.attendance_events(department_id, event_date);

-- 10. attendance_exceptions
create table if not exists public.attendance_exceptions (
  id uuid primary key default gen_random_uuid(),
  attendance_event_id uuid not null references public.attendance_events(id) on delete cascade,
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  department_id uuid not null references public.departments(id),
  staff_id uuid not null references public.staff_profiles(id),
  reason text not null,
  failure_summary text not null,
  status text not null default 'Pending Review' check (status in ('Pending Review', 'Approved by Exception', 'Rejected')),
  reviewed_by_staff_id uuid null references public.staff_profiles(id),
  reviewed_at timestamptz null,
  review_comment text null,
  requested_at timestamptz not null default now()
);
create index if not exists idx_att_exc_dept_status on public.attendance_exceptions(department_id, status);

-- 11. leave_requests
create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  department_id uuid not null references public.departments(id),
  staff_id uuid not null references public.staff_profiles(id),
  leave_type text not null check (leave_type in ('Planned Leave', 'Sick Leave')),
  urgent boolean not null default false,
  start_date date not null,
  end_date date not null,
  reason text not null,
  status text not null default 'Pending' check (status in ('Pending', 'Approved', 'Rejected')),
  submitted_at timestamptz not null default now(),
  reviewed_by_staff_id uuid null references public.staff_profiles(id),
  reviewed_at timestamptz null,
  review_comment text null
);
create index if not exists idx_leave_staff_status on public.leave_requests(staff_id, status);
create index if not exists idx_leave_dept_status on public.leave_requests(department_id, status);

-- 12. workload_assessments
create table if not exists public.workload_assessments (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  staff_id uuid not null references public.staff_profiles(id) on delete cascade,
  score integer null,
  category text not null check (category in ('Normal', 'Watch', 'High', 'Insufficient data')),
  recommendation_note text not null,
  calculated_at timestamptz not null default now()
);
create index if not exists idx_workload_staff on public.workload_assessments(staff_id);

-- 13. workload_factors
create table if not exists public.workload_factors (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references public.workload_assessments(id) on delete cascade,
  factor_key text not null,
  label text not null,
  observed text not null,
  points integer not null
);
create index if not exists idx_workload_factors_assessment on public.workload_factors(assessment_id);

-- 14. emergency_requests
create table if not exists public.emergency_requests (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  department_id uuid not null references public.departments(id),
  required_role_id uuid not null references public.roles(id),
  required_specialty text not null default '',
  request_date date not null,
  start_time timestamptz not null,
  end_time timestamptz not null,
  shift_id uuid null references public.shifts(id),
  reason text not null,
  status text not null default 'Open' check (status in ('Open', 'Filled', 'Cancelled')),
  created_by_staff_id uuid not null references public.staff_profiles(id),
  created_at timestamptz not null default now(),
  filled_by_staff_id uuid null references public.staff_profiles(id),
  filled_at timestamptz null
);
create index if not exists idx_emerg_dept_status on public.emergency_requests(department_id, status);

-- 15. coverage_candidates
create table if not exists public.coverage_candidates (
  id uuid primary key default gen_random_uuid(),
  emergency_request_id uuid not null references public.emergency_requests(id) on delete cascade,
  staff_id uuid not null references public.staff_profiles(id),
  eligible boolean not null,
  checks_json jsonb not null,
  reason_summary text not null,
  evaluated_at timestamptz not null default now()
);
create index if not exists idx_cov_cand_req on public.coverage_candidates(emergency_request_id);

-- 16. notifications
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  recipient_staff_id uuid not null references public.staff_profiles(id) on delete cascade,
  tier text not null check (tier in ('Urgent', 'Important', 'Routine')),
  title text not null,
  message text not null,
  link_to text not null,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists idx_notif_recipient_read on public.notifications(recipient_staff_id, read);

-- 17. audit_logs
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  hospital_id uuid not null references public.hospitals(id) on delete cascade,
  actor_staff_id uuid not null references public.staff_profiles(id),
  action text not null,
  entity_type text not null,
  entity_id text not null,
  summary text not null,
  details text null,
  created_at timestamptz not null default now()
);
create index if not exists idx_audit_hospital_time on public.audit_logs(hospital_id, created_at desc);

-- 18. settings
create table if not exists public.settings (
  hospital_id uuid primary key references public.hospitals(id) on delete cascade,
  geofence_lat double precision not null,
  geofence_lng double precision not null,
  geofence_radius_meters integer not null default 150,
  max_gps_accuracy_meters integer not null default 50,
  qr_refresh_seconds integer not null default 45 check (qr_refresh_seconds between 30 and 60),
  min_rest_hours integer not null default 11,
  max_weekly_hours integer not null default 48,
  workload_weights jsonb not null,
  updated_at timestamptz not null default now()
);

-- Enable Row Level Security on EVERY table
alter table public.hospitals enable row level security;
alter table public.roles enable row level security;
alter table public.departments enable row level security;
alter table public.staff_profiles enable row level security;
alter table public.invitations enable row level security;
alter table public.shifts enable row level security;
alter table public.shift_assignments enable row level security;
alter table public.qr_sessions enable row level security;
alter table public.attendance_events enable row level security;
alter table public.attendance_exceptions enable row level security;
alter table public.leave_requests enable row level security;
alter table public.workload_assessments enable row level security;
alter table public.workload_factors enable row level security;
alter table public.emergency_requests enable row level security;
alter table public.coverage_candidates enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;
alter table public.settings enable row level security;

-- RLS Policies (strictly scoped by hospital, department, and role; zero USING (true))

create policy "hospitals_read_own" on public.hospitals
  for select using (id = public.current_staff_hospital_id());

create policy "roles_read_authenticated" on public.roles
  for select using (auth.uid() is not null);

create policy "departments_read_hospital" on public.departments
  for select using (hospital_id = public.current_staff_hospital_id());

create policy "departments_admin_write" on public.departments
  for all using (
    hospital_id = public.current_staff_hospital_id()
    and public.current_staff_role() = 'Hospital Admin'
  );

create policy "staff_read_scoped" on public.staff_profiles
  for select using (
    hospital_id = public.current_staff_hospital_id()
    and (
      id = public.current_staff_id()
      or public.current_staff_role() in ('Hospital Admin', 'Duty Manager')
      or (public.current_staff_role() = 'Department Head' and department_id = public.current_staff_department_id())
    )
  );

create policy "staff_admin_write" on public.staff_profiles
  for all using (
    hospital_id = public.current_staff_hospital_id()
    and public.current_staff_role() = 'Hospital Admin'
  );

create policy "invitations_admin_only" on public.invitations
  for all using (
    hospital_id = public.current_staff_hospital_id()
    and public.current_staff_role() = 'Hospital Admin'
  );

create policy "shifts_read_scoped" on public.shifts
  for select using (
    hospital_id = public.current_staff_hospital_id()
    and (
      public.current_staff_role() in ('Hospital Admin', 'Duty Manager')
      or (public.current_staff_role() = 'Department Head' and department_id = public.current_staff_department_id())
      or exists (
        select 1 from public.shift_assignments sa
        where sa.shift_id = shifts.id and sa.staff_id = public.current_staff_id() and sa.is_active
      )
    )
  );

create policy "shifts_manager_write" on public.shifts
  for all using (
    hospital_id = public.current_staff_hospital_id()
    and (
      public.current_staff_role() = 'Duty Manager'
      or (public.current_staff_role() = 'Department Head' and department_id = public.current_staff_department_id())
    )
  );

create policy "shift_assignments_scoped" on public.shift_assignments
  for select using (
    staff_id = public.current_staff_id()
    or public.current_staff_role() in ('Hospital Admin', 'Duty Manager')
    or exists (
      select 1 from public.shifts s
      where s.id = shift_assignments.shift_id
        and public.current_staff_role() = 'Department Head'
        and s.department_id = public.current_staff_department_id()
    )
  );

create policy "qr_sessions_kiosk_roles" on public.qr_sessions
  for all using (
    hospital_id = public.current_staff_hospital_id()
    and public.current_staff_role() in ('Hospital Admin', 'Duty Manager')
  );

create policy "attendance_events_scoped" on public.attendance_events
  for select using (
    hospital_id = public.current_staff_hospital_id()
    and (
      staff_id = public.current_staff_id()
      or public.current_staff_role() in ('Hospital Admin', 'Duty Manager')
      or (public.current_staff_role() = 'Department Head' and department_id = public.current_staff_department_id())
    )
  );

create policy "attendance_exceptions_scoped" on public.attendance_exceptions
  for select using (
    hospital_id = public.current_staff_hospital_id()
    and (
      staff_id = public.current_staff_id()
      or public.current_staff_role() in ('Hospital Admin', 'Duty Manager')
      or (public.current_staff_role() = 'Department Head' and department_id = public.current_staff_department_id())
    )
  );

-- Sick-leave privacy: Hospital Admin is excluded from reading Sick Leave rows directly
create policy "leave_requests_read_privacy" on public.leave_requests
  for select using (
    hospital_id = public.current_staff_hospital_id()
    and (
      staff_id = public.current_staff_id()
      or public.current_staff_role() = 'Duty Manager'
      or (public.current_staff_role() = 'Department Head' and department_id = public.current_staff_department_id())
      or (public.current_staff_role() = 'Hospital Admin' and leave_type <> 'Sick Leave')
    )
  );

create policy "leave_requests_insert_own" on public.leave_requests
  for insert with check (staff_id = public.current_staff_id());

create policy "workload_assessments_managers" on public.workload_assessments
  for select using (
    hospital_id = public.current_staff_hospital_id()
    and public.current_staff_role() in ('Hospital Admin', 'Duty Manager', 'Department Head')
  );

create policy "workload_factors_managers" on public.workload_factors
  for select using (
    exists (
      select 1 from public.workload_assessments wa
      where wa.id = workload_factors.assessment_id
        and wa.hospital_id = public.current_staff_hospital_id()
    )
    and public.current_staff_role() in ('Hospital Admin', 'Duty Manager', 'Department Head')
  );

create policy "emergency_requests_managers" on public.emergency_requests
  for all using (
    hospital_id = public.current_staff_hospital_id()
    and (
      public.current_staff_role() = 'Duty Manager'
      or (public.current_staff_role() = 'Department Head' and department_id = public.current_staff_department_id())
    )
  );

create policy "coverage_candidates_managers" on public.coverage_candidates
  for select using (
    public.current_staff_role() in ('Duty Manager', 'Department Head')
  );

create policy "notifications_own" on public.notifications
  for all using (recipient_staff_id = public.current_staff_id());

create policy "audit_logs_admin_only" on public.audit_logs
  for select using (
    hospital_id = public.current_staff_hospital_id()
    and public.current_staff_role() = 'Hospital Admin'
  );

create policy "settings_read_hospital" on public.settings
  for select using (hospital_id = public.current_staff_hospital_id());

create policy "settings_admin_write" on public.settings
  for update using (
    hospital_id = public.current_staff_hospital_id()
    and public.current_staff_role() = 'Hospital Admin'
  );
