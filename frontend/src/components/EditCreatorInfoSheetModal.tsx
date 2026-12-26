import { useState } from 'react';
import { FileText } from 'lucide-react';
import { setCreatorAiInfoSheet } from '@/lib/api';

const textareaClassName =
  'w-full min-h-[240px] px-3 py-2 text-sm border border-gray-200 dark:border-white/10 rounded-lg bg-white dark:bg-white/5 focus:outline-none focus:ring-2 focus:ring-brand-500/40';

interface EditCreatorInfoSheetModalProps {
  creatorId: string;
  creatorName: string;
  currentInfoSheet: string;
  onClose: () => void;
  onSaved: () => void;
}

export default function EditCreatorInfoSheetModal({
  creatorId,
  creatorName,
  currentInfoSheet,
  onClose,
  onSaved,
}: EditCreatorInfoSheetModalProps) {
  const [infoSheet, setInfoSheet] = useState(currentInfoSheet);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const unchanged = infoSheet === currentInfoSheet;
  const canSave = !unchanged && !saving && infoSheet.length <= 20000;

  async function handleSave() {
    if (!canSave) return;

    setSaving(true);
    setError(null);

    try {
      await setCreatorAiInfoSheet(creatorId, infoSheet);
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save info sheet');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Close modal backdrop"
        className="absolute inset-0 bg-black/40"
        onClick={onClose}
      />

      <div className="relative bg-white dark:bg-[#111] rounded-xl shadow-xl w-full max-w-2xl border border-gray-200 dark:border-white/10 p-6">
        <div className="flex items-start gap-3 mb-4">
          <div className="w-10 h-10 rounded-full bg-brand-100 dark:bg-brand-900/30 flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5 text-brand-600 dark:text-brand-400" />
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="text-lg font-semibold">AI Info Sheet</h3>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
              Personalized notes for {creatorName}. Warmup uses this as the
              approved creator profile: voice, offers, limits, and facts.
            </p>
          </div>
        </div>

        <div className="mb-4">
          <label
            htmlFor="creator-ai-info-sheet"
            className="block text-sm font-medium mb-1.5"
          >
            Info sheet
          </label>
          <textarea
            id="creator-ai-info-sheet"
            value={infoSheet}
            onChange={(e) => setInfoSheet(e.target.value)}
            placeholder="Voice, pet names, what she offers, limits, session format, and anything the AI should know about this model."
            className={textareaClassName}
            autoFocus
            disabled={saving}
            maxLength={20000}
          />
          <p className="mt-1.5 text-xs text-gray-400">
            {infoSheet.length}/20000
          </p>
        </div>

        {error && (
          <p className="text-sm text-red-600 dark:text-red-400 mb-4">{error}</p>
        )}

        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="px-4 py-2 text-sm font-medium border border-gray-200 dark:border-white/10 rounded-lg hover:bg-gray-50 dark:hover:bg-white/5 transition-colors disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={!canSave}
            className="px-4 py-2 text-sm font-medium text-white bg-brand-600 hover:bg-brand-500 rounded-lg transition-colors disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}
