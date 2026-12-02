import { TaraAssistantPanel } from '../components/TaraAssistantPanel';

export function TaraPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900">
          TARA Workforce Assistant
        </h1>
        <p className="mt-0.5 text-sm text-slate-600">
          Ask questions in English or ಕನ್ನಡ (Kannada). TARA reads your
          role-authorised CareGrid records and never makes changes on its own.
        </p>
      </div>

      <TaraAssistantPanel />
    </div>
  );
}
