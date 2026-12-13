import { useCallback, useEffect, useState } from 'react';
import AppLayout from '@/components/AppLayout';
import { useToast } from '@/context/ToastContext';
import {
  createTranslationTerm,
  deleteTranslationTerm,
  getCreatorTranslationProfile,
  getCreators,
  getTranslationTerms,
  getTranslatorSettings,
  saveCreatorTranslationProfile,
  updateTranslationTerm,
  updateTranslatorSettings,
  type Creator,
  type CreatorTranslationProfile,
  type TranslationTerm,
  type TranslatorSettings,
} from '@/lib/api';

const inputClass =
  'w-full rounded-lg border border-gray-200 dark:border-white/10 bg-white dark:bg-zinc-900 px-3 py-2 text-sm';
const labelClass = 'block text-[10px] font-bold uppercase tracking-wider text-gray-500 dark:text-zinc-400 mb-1';

type Tab = 'settings' | 'dictionary' | 'profiles';

const EMPTY_TERM: Partial<TranslationTerm> = {
  scope: 'global',
  platform: null,
  creatorId: null,
  sourceTerm: '',
  preferredGerman: '',
  alternatives: [],
  prohibitedTranslations: [],
  usageContext: '',
  inflectionNotes: '',
  priority: 0,
  enabled: true,
};

function lines(value: string): string[] {
  return value.split('\n').map((line) => line.trim()).filter(Boolean);
}

export default function TranslatorSettings() {
  const { toast } = useToast();
  const [tab, setTab] = useState<Tab>('settings');
  const [settings, setSettings] = useState<TranslatorSettings | null>(null);
  const [terms, setTerms] = useState<TranslationTerm[]>([]);
  const [creators, setCreators] = useState<Creator[]>([]);
  const [draft, setDraft] = useState<Partial<TranslationTerm>>(EMPTY_TERM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [creatorId, setCreatorId] = useState('');
  const [profile, setProfile] = useState<CreatorTranslationProfile | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const [nextSettings, nextTerms, nextCreators] = await Promise.all([
      getTranslatorSettings(),
      getTranslationTerms(),
      getCreators(),
    ]);
    setSettings(nextSettings);
    setTerms(nextTerms);
    setCreators(nextCreators.creators);
  }, []);

  useEffect(() => {
    void load().catch((error) => {
      toast.error(error instanceof Error ? error.message : 'Failed to load translator settings');
    });
  }, [load, toast]);

  useEffect(() => {
    if (!creatorId) {
      setProfile(null);
      return;
    }
    void getCreatorTranslationProfile(creatorId)
      .then(setProfile)
      .catch((error) => {
        toast.error(error instanceof Error ? error.message : 'Failed to load profile');
      });
  }, [creatorId, toast]);

  async function saveSettings() {
    if (!settings) return;
    setSaving(true);
    try {
      setSettings(await updateTranslatorSettings(settings));
      toast.success('Translator settings saved');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  async function saveTerm() {
    setSaving(true);
    try {
      if (editingId) await updateTranslationTerm(editingId, draft);
      else await createTranslationTerm(draft);
      setDraft(EMPTY_TERM);
      setEditingId(null);
      setTerms(await getTranslationTerms());
      toast.success('Dictionary entry saved');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  async function saveProfile() {
    if (!profile) return;
    setSaving(true);
    try {
      setProfile(await saveCreatorTranslationProfile(profile.creatorId, profile));
      toast.success('Creator profile saved');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppLayout title="Translator Settings" activePage="translatorSettings">
      <div className="max-w-5xl mx-auto p-6 space-y-4">
        <div>
          <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Translator Settings</h1>
          <p className="text-sm text-gray-500 dark:text-zinc-400 mt-1">
            Global defaults, terminology, and creator style. Style never overrides prices, boundaries, or informal address.
          </p>
        </div>
        <div className="flex gap-2">
          {(['settings', 'dictionary', 'profiles'] as Tab[]).map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setTab(item)}
              className={`rounded-lg px-3 py-1.5 text-sm capitalize ${
                tab === item
                  ? 'bg-gray-900 text-white dark:bg-white dark:text-black'
                  : 'border border-gray-200 dark:border-white/10'
              }`}
            >
              {item}
            </button>
          ))}
        </div>

        {tab === 'settings' && settings && (
          <div className="surface-card p-4 grid gap-3 sm:grid-cols-2">
            <label>
              <span className={labelClass}>Default mode</span>
              <select
                className={inputClass}
                value={settings.defaultMode}
                onChange={(event) =>
                  setSettings({ ...settings, defaultMode: event.target.value as TranslatorSettings['defaultMode'] })
                }
              >
                <option value="strict">Strict</option>
                <option value="contextual">Contextual</option>
                <option value="protected">Protected</option>
              </select>
            </label>
            <label>
              <span className={labelClass}>Default context window</span>
              <select
                className={inputClass}
                value={settings.defaultContextWindow}
                onChange={(event) =>
                  setSettings({ ...settings, defaultContextWindow: Number(event.target.value) })
                }
              >
                {[8, 12, 20, 30, 50].map((size) => (
                  <option key={size} value={size}>{size} messages</option>
                ))}
              </select>
            </label>
            <label>
              <span className={labelClass}>Temperature</span>
              <input
                className={inputClass}
                type="number"
                min={0}
                max={1}
                step={0.1}
                value={settings.temperature}
                onChange={(event) => setSettings({ ...settings, temperature: Number(event.target.value) })}
              />
            </label>
            <label>
              <span className={labelClass}>Model override</span>
              <input
                className={inputClass}
                value={settings.model}
                placeholder="Leave empty to use the server default"
                onChange={(event) => setSettings({ ...settings, model: event.target.value })}
              />
            </label>
            <label>
              <span className={labelClass}>Retention days</span>
              <input
                className={inputClass}
                type="number"
                min={7}
                value={settings.retentionDays}
                onChange={(event) => setSettings({ ...settings, retentionDays: Number(event.target.value) })}
              />
            </label>
            <label>
              <span className={labelClass}>Request timeout ms</span>
              <input
                className={inputClass}
                type="number"
                min={5000}
                value={settings.requestTimeoutMs}
                onChange={(event) => setSettings({ ...settings, requestTimeoutMs: Number(event.target.value) })}
              />
            </label>
            <label>
              <span className={labelClass}>Prompt USD per million tokens</span>
              <input
                className={inputClass}
                type="number"
                min={0}
                step={0.01}
                value={settings.promptUsdPerMillion}
                onChange={(event) => setSettings({ ...settings, promptUsdPerMillion: Number(event.target.value) })}
              />
            </label>
            <label>
              <span className={labelClass}>Completion USD per million tokens</span>
              <input
                className={inputClass}
                type="number"
                min={0}
                step={0.01}
                value={settings.completionUsdPerMillion}
                onChange={(event) =>
                  setSettings({ ...settings, completionUsdPerMillion: Number(event.target.value) })
                }
              />
            </label>
            <div className="sm:col-span-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveSettings()}
                className="rounded-lg bg-gray-900 dark:bg-white dark:text-black text-white px-4 py-2 text-sm font-medium disabled:opacity-50"
              >
                Save settings
              </button>
              <p className="mt-2 text-xs text-gray-500 dark:text-zinc-500">
                Cost figures are estimates from these rates. Zero means the dashboard shows an unpriced average.
              </p>
            </div>
          </div>
        )}

        {tab === 'dictionary' && (
          <div className="space-y-4">
            <div className="surface-card p-4 grid gap-3 sm:grid-cols-2">
              <label>
                <span className={labelClass}>Scope</span>
                <select
                  className={inputClass}
                  value={draft.scope}
                  onChange={(event) =>
                    setDraft({ ...draft, scope: event.target.value as TranslationTerm['scope'] })
                  }
                >
                  <option value="global">Global</option>
                  <option value="platform">Platform</option>
                  <option value="creator">Creator</option>
                </select>
              </label>
              {draft.scope === 'platform' && (
                <label>
                  <span className={labelClass}>Platform</span>
                  <select
                    className={inputClass}
                    value={draft.platform || ''}
                    onChange={(event) => setDraft({ ...draft, platform: event.target.value })}
                  >
                    <option value="">Select</option>
                    <option value="maloum">Maloum</option>
                    <option value="4based">4based</option>
                    <option value="telegram">Telegram</option>
                  </select>
                </label>
              )}
              {draft.scope === 'creator' && (
                <label>
                  <span className={labelClass}>Creator</span>
                  <select
                    className={inputClass}
                    value={draft.creatorId || ''}
                    onChange={(event) => setDraft({ ...draft, creatorId: event.target.value })}
                  >
                    <option value="">Select</option>
                    {creators.map((creator) => (
                      <option key={creator.id} value={creator.id}>
                        {creator.displayName} · {creator.platform}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                <span className={labelClass}>Source term</span>
                <input
                  className={inputClass}
                  value={draft.sourceTerm || ''}
                  onChange={(event) => setDraft({ ...draft, sourceTerm: event.target.value })}
                />
              </label>
              <label>
                <span className={labelClass}>Preferred German</span>
                <input
                  className={inputClass}
                  value={draft.preferredGerman || ''}
                  onChange={(event) => setDraft({ ...draft, preferredGerman: event.target.value })}
                />
              </label>
              <label>
                <span className={labelClass}>Alternatives, one per line</span>
                <textarea
                  className={inputClass}
                  rows={3}
                  value={(draft.alternatives || []).join('\n')}
                  onChange={(event) => setDraft({ ...draft, alternatives: lines(event.target.value) })}
                />
              </label>
              <label>
                <span className={labelClass}>Prohibited translations, one per line</span>
                <textarea
                  className={inputClass}
                  rows={3}
                  value={(draft.prohibitedTranslations || []).join('\n')}
                  onChange={(event) =>
                    setDraft({ ...draft, prohibitedTranslations: lines(event.target.value) })
                  }
                />
              </label>
              <label className="sm:col-span-2">
                <span className={labelClass}>Usage context</span>
                <input
                  className={inputClass}
                  value={draft.usageContext || ''}
                  onChange={(event) => setDraft({ ...draft, usageContext: event.target.value })}
                />
              </label>
              <label className="sm:col-span-2">
                <span className={labelClass}>Inflection notes</span>
                <input
                  className={inputClass}
                  value={draft.inflectionNotes || ''}
                  onChange={(event) => setDraft({ ...draft, inflectionNotes: event.target.value })}
                />
              </label>
              <label>
                <span className={labelClass}>Priority</span>
                <input
                  className={inputClass}
                  type="number"
                  value={draft.priority ?? 0}
                  onChange={(event) => setDraft({ ...draft, priority: Number(event.target.value) })}
                />
              </label>
              <label className="flex items-end gap-2 pb-2">
                <input
                  type="checkbox"
                  checked={draft.enabled !== false}
                  onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })}
                />
                <span className="text-sm">Enabled</span>
              </label>
              <div className="sm:col-span-2 flex gap-2">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void saveTerm()}
                  className="rounded-lg bg-gray-900 dark:bg-white dark:text-black text-white px-4 py-2 text-sm font-medium"
                >
                  {editingId ? 'Update entry' : 'Add entry'}
                </button>
                {editingId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(null);
                      setDraft(EMPTY_TERM);
                    }}
                    className="rounded-lg border border-gray-200 dark:border-white/10 px-4 py-2 text-sm"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>
            <div className="surface-card overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-200 dark:border-white/10 text-left text-xs uppercase tracking-wide text-gray-500">
                    <th className="p-3">Term</th>
                    <th className="p-3">German</th>
                    <th className="p-3">Scope</th>
                    <th className="p-3">On</th>
                    <th className="p-3" />
                  </tr>
                </thead>
                <tbody>
                  {terms.map((term) => (
                    <tr key={term.id} className="border-b border-gray-100 dark:border-white/5">
                      <td className="p-3">{term.sourceTerm}</td>
                      <td className="p-3">{term.preferredGerman}</td>
                      <td className="p-3">{term.scope}</td>
                      <td className="p-3">{term.enabled ? 'Yes' : 'No'}</td>
                      <td className="p-3 text-right space-x-2">
                        <button
                          type="button"
                          className="text-xs underline"
                          onClick={() => {
                            setEditingId(term.id);
                            setDraft(term);
                          }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="text-xs underline"
                          onClick={() => {
                            void updateTranslationTerm(term.id, { ...term, enabled: !term.enabled })
                              .then(() => getTranslationTerms())
                              .then(setTerms)
                              .catch((error) => toast.error(error instanceof Error ? error.message : 'Update failed'));
                          }}
                        >
                          {term.enabled ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          className="text-xs underline text-red-500"
                          onClick={() => {
                            void deleteTranslationTerm(term.id)
                              .then(() => getTranslationTerms())
                              .then(setTerms)
                              .catch((error) => toast.error(error instanceof Error ? error.message : 'Delete failed'));
                          }}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'profiles' && (
          <div className="surface-card p-4 space-y-3">
            <label>
              <span className={labelClass}>Creator</span>
              <select className={inputClass} value={creatorId} onChange={(event) => setCreatorId(event.target.value)}>
                <option value="">Select a creator</option>
                {creators.map((creator) => (
                  <option key={creator.id} value={creator.id}>
                    {creator.displayName} · {creator.platform}
                  </option>
                ))}
              </select>
            </label>
            {profile && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="sm:col-span-2">
                  <span className={labelClass}>Language style</span>
                  <input
                    className={inputClass}
                    value={profile.languageStyle}
                    onChange={(event) => setProfile({ ...profile, languageStyle: event.target.value })}
                  />
                </label>
                <label>
                  <span className={labelClass}>Message length</span>
                  <select
                    className={inputClass}
                    value={profile.messageLength}
                    onChange={(event) =>
                      setProfile({
                        ...profile,
                        messageLength: event.target.value as CreatorTranslationProfile['messageLength'],
                      })
                    }
                  >
                    <option value="short">Short</option>
                    <option value="medium">Medium</option>
                    <option value="long">Long</option>
                  </select>
                </label>
                <label>
                  <span className={labelClass}>Region</span>
                  <select
                    className={inputClass}
                    value={profile.regionalPreference}
                    onChange={(event) =>
                      setProfile({
                        ...profile,
                        regionalPreference: event.target.value as CreatorTranslationProfile['regionalPreference'],
                      })
                    }
                  >
                    <option value="standard">Standard German</option>
                    <option value="northern">Northern</option>
                    <option value="southern">Southern</option>
                    <option value="austrian">Austrian</option>
                    <option value="swiss">Swiss-influenced</option>
                  </select>
                </label>
                {([
                  ['formality', 'Formality, still du'],
                  ['casualness', 'Casualness'],
                  ['playfulness', 'Playfulness'],
                  ['dominance', 'Dominance'],
                  ['emojiPreference', 'Emoji'],
                ] as const).map(([key, label]) => (
                  <label key={key}>
                    <span className={labelClass}>{label} 0–5</span>
                    <input
                      className={inputClass}
                      type="number"
                      min={0}
                      max={5}
                      value={profile[key]}
                      onChange={(event) => setProfile({ ...profile, [key]: Number(event.target.value) })}
                    />
                  </label>
                ))}
                <label>
                  <span className={labelClass}>Capitalization</span>
                  <select
                    className={inputClass}
                    value={profile.capitalization}
                    onChange={(event) =>
                      setProfile({
                        ...profile,
                        capitalization: event.target.value as CreatorTranslationProfile['capitalization'],
                      })
                    }
                  >
                    <option value="normal">Normal</option>
                    <option value="lowercase">Lowercase starts</option>
                    <option value="sentence">Sentence case</option>
                  </select>
                </label>
                <label>
                  <span className={labelClass}>Punctuation</span>
                  <select
                    className={inputClass}
                    value={profile.punctuation}
                    onChange={(event) =>
                      setProfile({
                        ...profile,
                        punctuation: event.target.value as CreatorTranslationProfile['punctuation'],
                      })
                    }
                  >
                    <option value="light">Light</option>
                    <option value="standard">Standard</option>
                    <option value="expressive">Expressive</option>
                  </select>
                </label>
                <label className="sm:col-span-2">
                  <span className={labelClass}>Preferred vocabulary, one per line</span>
                  <textarea
                    className={inputClass}
                    rows={3}
                    value={profile.preferredVocabulary.join('\n')}
                    onChange={(event) => setProfile({ ...profile, preferredVocabulary: lines(event.target.value) })}
                  />
                </label>
                <label className="sm:col-span-2">
                  <span className={labelClass}>Custom terminology</span>
                  <textarea
                    className={inputClass}
                    rows={2}
                    value={profile.customTerminology}
                    onChange={(event) => setProfile({ ...profile, customTerminology: event.target.value })}
                  />
                </label>
                <label>
                  <span className={labelClass}>Mode override</span>
                  <select
                    className={inputClass}
                    value={profile.modeOverride || ''}
                    onChange={(event) =>
                      setProfile({
                        ...profile,
                        modeOverride: (event.target.value || null) as CreatorTranslationProfile['modeOverride'],
                      })
                    }
                  >
                    <option value="">Use global default</option>
                    <option value="strict">Strict</option>
                    <option value="contextual">Contextual</option>
                    <option value="protected">Protected</option>
                  </select>
                </label>
                <label>
                  <span className={labelClass}>Context override</span>
                  <select
                    className={inputClass}
                    value={profile.contextWindowOverride || ''}
                    onChange={(event) =>
                      setProfile({
                        ...profile,
                        contextWindowOverride: event.target.value ? Number(event.target.value) : null,
                      })
                    }
                  >
                    <option value="">Use global default</option>
                    {[8, 12, 20, 30, 50].map((size) => (
                      <option key={size} value={size}>{size}</option>
                    ))}
                  </select>
                </label>
                <label className="sm:col-span-2">
                  <span className={labelClass}>Preferred expressions, one per line</span>
                  <textarea
                    className={inputClass}
                    rows={3}
                    value={profile.preferredExpressions.join('\n')}
                    onChange={(event) => setProfile({ ...profile, preferredExpressions: lines(event.target.value) })}
                  />
                </label>
                <label className="sm:col-span-2">
                  <span className={labelClass}>Prohibited expressions, one per line</span>
                  <textarea
                    className={inputClass}
                    rows={3}
                    value={profile.prohibitedExpressions.join('\n')}
                    onChange={(event) => setProfile({ ...profile, prohibitedExpressions: lines(event.target.value) })}
                  />
                </label>
                <label className="sm:col-span-2">
                  <span className={labelClass}>Additional style instructions</span>
                  <textarea
                    className={inputClass}
                    rows={3}
                    value={profile.additionalInstructions}
                    onChange={(event) => setProfile({ ...profile, additionalInstructions: event.target.value })}
                  />
                </label>
                <div className="sm:col-span-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void saveProfile()}
                    className="rounded-lg bg-gray-900 dark:bg-white dark:text-black text-white px-4 py-2 text-sm font-medium"
                  >
                    Save profile
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </AppLayout>
  );
}
