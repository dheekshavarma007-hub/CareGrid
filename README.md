# CareGrid — Hospital Workforce Management System

> **Bringing Every Hospital Team Together.**  
> Prototype with fictional data (`CareGrid City Hospital, Bengaluru`).

CareGrid is a role-based hospital workforce prototype covering employee & department directories, conflict-checked shift scheduling, rules-based round-robin Auto-Schedule (Draft) rosters, rotating single-use QR + GPS geofenced attendance, leave & urgent sick-leave impact analysis, rule-based workload exposure scoring, emergency staff replacement, and the bilingual TARA assistant (English and Kannada).

---

## 1. Running Locally

```bash
npm ci
npm run dev
```

Open `http://localhost:3000`. No environment variables are required in prototype mode; data persists in browser storage on the current device.

Run unit tests (pure scheduling, workload, candidate ranking, crypto, and TARA rules):

```bash
npx --yes tsx --test src/utils/rules.test.ts
```

Build production bundle:

```bash
npm run build
```

---

## 2. Test Accounts (Fictional Data)

Shared development password for all seeded accounts: `CareGrid@2026`

| Role | Employee ID | Name | Email |
| :--- | :--- | :--- | :--- |
| Hospital Admin | `CG033` | Anil Patil | `cg033@example.test` |
| Duty Manager | `CG017` | Pooja Iyer | `cg017@example.test` |
| Department Head (Emergency) | `CG001` | Aarav Rao | `cg001@example.test` |
| Doctor | `CG002` | Ananya Shetty | `cg002@example.test` |
| Nurse | `CG019` | Maya Joshi | `cg019@example.test` |
| Allied Medical Staff | `CG025` | Kiran Rao | `cg025@example.test` |
| Corporate/Operations Staff | `CG035` | Rahul Thomas | `cg035@example.test` |

---

## 3. Trying the QR + GPS Attendance Flow

1. Sign in as **Hospital Admin (`CG033`)** or **Duty Manager (`CG017`)** and open **`/attendance/qr`** in one tab/screen to display the live rotating QR code and grouped backup code.
2. Optionally, in **Settings > Hospital & Attendance Geofence**, click **"Use my current location as hospital centre"** (or enable **Test tools > Use test location > Inside hospital** if the browser blocks GPS).
3. In another window or mobile device, sign in as a staff member (for example **`CG019`**) and open **`/attendance`**, then tap **Scan to Mark Attendance** to verify via camera QR, uploaded QR screenshot, or backup code.

---

## 4. Auto-Schedule (Draft) — Round-Robin Rotating Roster

1. Sign in as **Duty Manager (`CG017`)** (all clinical departments) or **Department Head (`CG001`)** (own department) and open **`/shifts/auto-schedule`**.
2. Choose department, start date, horizon (`7` or `14` days), shift types (`Morning 07:00–15:00`, `Evening 15:00–23:00`, `Night 23:00–07:00`), and per-role shift minimums (configurable defaults in **Settings**).
3. Click **Generate Draft** to build a proposed roster using the circle pattern (`Morning, Morning, Evening, Evening, Night, Off, Off`) checked against approved leave, minimum 11h rest, 48h max weekly hours, role/department eligibility, active status, and shift overlaps.
4. Review the fairness summary, cover assignment reasons, and any honest **Unfilled** slots; click any draft cell to adjust manually, then **Discard draft** or **Publish schedule** (with optional **"Replace existing shifts"** confirmation).

---

## 5. Prepared Supabase Deployment Kit (Not Connected Yet)

The repository includes prepared files for future Supabase migration (not wired or deployed in this prototype):

- `supabase/migrations/001_schema.sql` — 18-table PostgreSQL schema with foreign keys, indexes, and strict Row Level Security policies (including `qr_sessions` storing SHA-256 `token_hash` only and sick-leave privacy policies).
- `supabase/functions/qr-generate/index.ts` — Edge Function for server-side rotating kiosk token generation.
- `supabase/functions/qr-verify/index.ts` — Edge Function for server-side QR hash + GPS geofence verification.

### Steps to Connect Supabase Later
1. Create a Supabase project and run `supabase/migrations/001_schema.sql` via the Supabase SQL Editor or CLI (`supabase db push`).
2. Deploy the two Edge Functions (`supabase functions deploy qr-generate` and `supabase functions deploy qr-verify`).
3. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env` (from `.env.example`) and swap the calls inside `src/services/caregridService.ts` from browser storage to `@supabase/supabase-js` and `supabase.functions.invoke(...)`.
4. Under **Supabase Dashboard > Authentication > URL Configuration**, add your production URL and `https://<your-domain>/**` to **Redirect URLs**.

---

## 6. Deploying to Render (Static Site)

1. Create a **Static Site** in Render connected to this repository.
2. **Build Command**: `npm ci && npm run build`
3. **Publish Directory**: `dist`
4. Add a **Rewrite Rule** for SPA routing:
   - Source: `/*`
   - Destination: `/index.html`
   - Action: `Rewrite`
5. Add the Render URL (`https://<app-name>.onrender.com/**`) to your Supabase Auth Redirect URLs once connected.
