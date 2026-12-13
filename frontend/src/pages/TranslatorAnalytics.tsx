import { useCallback, useEffect, useState } from 'react';
import AppLayout from '@/components/AppLayout';
import { useToast } from '@/context/ToastContext';
import {
  getCreators,
  getStaff,
  getTranslationEvents,
  getTranslatorAnalytics,
  type Creator,
  type TranslationEventRecord,
  type TranslatorAnalytics,
  type User,
} from '@/lib/api';

const inputClass =
  'w-full rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-zinc-900 px-3 py-2 text-sm';
const labelClass = 'block text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-zinc-400 mb-1';

function percent(value: number): string {
  return `${Math.round(value * 1000) / 10}%`;
}

export default function TranslatorAnalyticsPage() {
  const { toast } = useToast();
  const [creators, setCreators] = useState<Creator[]>([]);
  const [staff, setStaff] = useState<User[]>([]);
  const [analytics, setAnalytics] = useState<TranslatorAnalytics | null>(null);
  const [events, setEvents] = useState<TranslationEventRecord[]>([]);
  const [filters, setFilters] = useState({
    startDate: '',
    endDate: '',
    chatterId: '',
    creatorId: '',
    platform: '',
    mode: '',
    classification: '',
    riskLevel: '',
    bucket: 'day',
  });

  const load = useCallback(async () => {
    const params: Record<string, string> = { flagged: '0' };
    for (const [key, value] of Object.entries(filters)) {
      if (value) params[key] = value;
    }
    const [nextAnalytics, nextEvents] = await Promise.all([
      getTranslatorAnalytics(params),
      getTranslationEvents({ ...params, flagged: '1' }),
    ]);
    setAnalytics(nextAnalytics);
    setEvents(nextEvents);
  }, [filters]);

  useEffect(() => {
    void Promise.all([getCreators(), getStaff()])
      .then(([creatorResult, staffResult]) => {
        setCreators(creatorResult.creators);
        setStaff(staffResult.staff);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    void load().catch((error) => {
      toast.error(error instanceof Error ? error.message : 'Failed to load translator analytics');
    });
  }, [load, toast]);

  const cards = analytics
    ? [
        ['Translations', String(analytics.total)],
        ['Contextual corrections', percent(analytics.contextualCorrectionRate)],
        ['Major misunderstandings', percent(analytics.majorMisunderstandingRate)],
        ['Minor misunderstandings', percent(analytics.minorMisunderstandingRate)],
        ['Repeated questions', percent(analytics.repeatedQuestionRate)],
        ['Formal pronouns detected', percent(analytics.formalPronounRate)],
        ['Commercial failures', String(analytics.commercialValidationFailures)],
        ['Unsupported promises', String(analytics.unsupportedPromiseDetections)],
        ['Acceptance', percent(analytics.acceptanceRate)],
        ['Manual edits', percent(analytics.manualEditingRate)],
        ['Avg time', analytics.averageProcessingMs == null ? '—' : `${Math.round(analytics.averageProcessingMs)} ms`],
        ['Avg cost', analytics.averageCostUsd == null ? '—' : `$${analytics.averageCostUsd.toFixed(4)}`],
      ]
    : [];

  return (
    <AppLayout title="Translator Analytics" activePage="translatorAnalytics">
      <div className="max-w-6xl mx-auto p-6 space-y-4">
        <div>
          <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Translator Analytics</h1>
          <p className="text-sm text-gray-500 dark:text-zinc-400 mt-1">
            Rates are divided by the number of translations in the filter. AI classes are review signals, not proof of a chatter mistake, and they are not a basis for discipline on their own.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <label>
            <span className={labelClass}>From</span>
            <input className={inputClass} type="date" value={filters.startDate} onChange={(event) => setFilters({ ...filters, startDate: event.target.value })} />
          </label>
          <label>
            <span className={labelClass}>To</span>
            <input className={inputClass} type="date" value={filters.endDate} onChange={(event) => setFilters({ ...filters, endDate: event.target.value })} />
          </label>
          <label>
            <span className={labelClass}>Chatter</span>
            <select className={inputClass} value={filters.chatterId} onChange={(event) => setFilters({ ...filters, chatterId: event.target.value })}>
              <option value="">All</option>
              {staff.map((person) => (
                <option key={person.id} value={person.id}>{person.name}</option>
              ))}
            </select>
          </label>
          <label>
            <span className={labelClass}>Creator</span>
            <select className={inputClass} value={filters.creatorId} onChange={(event) => setFilters({ ...filters, creatorId: event.target.value })}>
              <option value="">All</option>
              {creators.map((creator) => (
                <option key={creator.id} value={creator.id}>{creator.displayName}</option>
              ))}
            </select>
          </label>
          <label>
            <span className={labelClass}>Platform</span>
            <select className={inputClass} value={filters.platform} onChange={(event) => setFilters({ ...filters, platform: event.target.value })}>
              <option value="">All</option>
              <option value="maloum">Maloum</option>
              <option value="4based">4based</option>
              <option value="telegram">Telegram</option>
            </select>
          </label>
          <label>
            <span className={labelClass}>Mode</span>
            <select className={inputClass} value={filters.mode} onChange={(event) => setFilters({ ...filters, mode: event.target.value })}>
              <option value="">All</option>
              <option value="strict">Strict</option>
              <option value="contextual">Contextual</option>
              <option value="protected">Protected</option>
            </select>
          </label>
          <label>
            <span className={labelClass}>Category</span>
            <select className={inputClass} value={filters.classification} onChange={(event) => setFilters({ ...filters, classification: event.target.value })}>
              <option value="">All</option>
              {['CORRECT', 'MINOR_MISUNDERSTANDING', 'MAJOR_MISUNDERSTANDING', 'UNRELATED_RESPONSE', 'AMBIGUOUS_CONTEXT', 'REPEATED_QUESTION', 'INCORRECT_REFERENCE', 'INCORRECT_TONE', 'INSUFFICIENT_CONTEXT'].map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </label>
          <label>
            <span className={labelClass}>Risk</span>
            <select className={inputClass} value={filters.riskLevel} onChange={(event) => setFilters({ ...filters, riskLevel: event.target.value })}>
              <option value="">All</option>
              {['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </label>
          <label>
            <span className={labelClass}>Bucket</span>
            <select className={inputClass} value={filters.bucket} onChange={(event) => setFilters({ ...filters, bucket: event.target.value })}>
              <option value="day">Daily</option>
              <option value="week">Weekly</option>
              <option value="month">Monthly</option>
            </select>
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {cards.map(([label, value]) => (
            <div key={label} className="surface-card p-4">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-zinc-400">{label}</p>
              <p className="mt-1 text-xl font-semibold text-gray-900 dark:text-white">{value}</p>
            </div>
          ))}
        </div>

        {analytics && analytics.series.length > 0 && (
          <div className="surface-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 dark:border-white/10 text-left text-xs uppercase tracking-wide text-gray-500">
                  <th className="p-3">Period</th>
                  <th className="p-3">Translations</th>
                </tr>
              </thead>
              <tbody>
                {analytics.series.map((row) => (
                  <tr key={row.bucket} className="border-b border-gray-100 dark:border-white/5">
                    <td className="p-3">{new Date(row.bucket).toLocaleDateString()}</td>
                    <td className="p-3">{row.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="surface-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 dark:border-white/10 text-left text-xs uppercase tracking-wide text-gray-500">
                <th className="p-3">When</th>
                <th className="p-3">Chatter</th>
                <th className="p-3">Creator</th>
                <th className="p-3">Fan</th>
                <th className="p-3">Context</th>
                <th className="p-3">Class</th>
                <th className="p-3">Risk</th>
                <th className="p-3">Decision</th>
                <th className="p-3">Proposed</th>
                <th className="p-3">German</th>
              </tr>
            </thead>
            <tbody>
              {events.map((event) => (
                <tr key={event.id} className="border-b border-gray-100 dark:border-white/5 align-top">
                  <td className="p-3 whitespace-nowrap">{new Date(event.createdAt).toLocaleString()}</td>
                  <td className="p-3">{event.chatterName || '—'}</td>
                  <td className="p-3">{event.creatorName || '—'}</td>
                  <td className="p-3">{event.fanName || '—'}</td>
                  <td className="p-3 max-w-xs space-y-1">
                    <p>
                      <span className="font-medium text-gray-500 dark:text-zinc-400">DE </span>
                      {event.editedText || event.translatedText}
                    </p>
                    <p>
                      <span className="font-medium text-gray-500 dark:text-zinc-400">EN </span>
                      {event.contextEnglish || '—'}
                    </p>
                  </td>
                  <td className="p-3">{event.classification}</td>
                  <td className="p-3">{event.riskLevel}</td>
                  <td className="p-3">
                    {event.chatterDecision || 'AI suggestion'}
                    {event.manuallyEdited ? ' · edited' : ''}
                  </td>
                  <td className="p-3 max-w-xs">{event.proposedText}</td>
                  <td className="p-3 max-w-xs">{event.editedText || event.translatedText}</td>
                </tr>
              ))}
              {events.length === 0 && (
                <tr>
                  <td className="p-3 text-gray-500" colSpan={10}>No flagged translations in this filter.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AppLayout>
  );
}
