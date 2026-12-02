export function AboutPage() {
  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
          <img
            src="/assets/aistudio/image_3a807e0e.png"
            alt="CareGrid Logo"
            className="h-16 w-auto rounded-lg object-contain"
            referrerPolicy="no-referrer"
          />
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              CareGrid - Hospital Workforce Management System
            </h1>
            <p className="mt-0.5 text-sm font-medium text-teal-700">
              Bringing Every Hospital Team Together.
            </p>
          </div>
        </div>

        <div className="mt-6 space-y-4 text-sm leading-relaxed text-slate-700">
          <p>
            CareGrid coordinates hospital teams across clinical, allied medical,
            and corporate/operations departments — covering roster conflict
            prevention, rotating single-use QR + GPS geofenced attendance,
            leave &amp; urgent sick-reporting impact analysis, rule-based
            workload exposure indicators, and transparent emergency staff
            coverage.
          </p>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 space-y-1.5">
            <p className="font-semibold text-slate-900">
              Core Operational Safeguards
            </p>
            <p>
              • Assistant, not agent: TARA and the workload engine only read
              data, explain, and recommend. No schedule, leave, or staff change
              ever occurs without explicit human confirmation.
            </p>
            <p>
              • Not a patient diagnosis system and not a hospital finder.
            </p>
            <p>
              • Workload scores support roster planning only and are never
              medical judgements or grounds for discipline.
            </p>
          </div>

          <p className="border-t border-slate-100 pt-4 text-xs font-semibold text-slate-500">
            Prototype with fictional data.
          </p>
        </div>
      </div>
    </div>
  );
}
