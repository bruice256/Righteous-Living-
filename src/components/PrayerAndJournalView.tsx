import { useEffect, useState } from 'react';
import { Heart, Trash2, Send } from 'lucide-react';
import type {
  ContentItem,
  JournalMood,
  PrayerCategory,
  PrayerRequestItem,
} from '../types';
import { ExamenView } from './ExamenView';
import { GuidedPrayerView } from './GuidedPrayerView';
import { ScriptureText } from './ScriptureText';
import type { BibleRefTarget } from '../lib/bibleRefParser';

interface PrayerAndJournalViewProps {
  items: ContentItem[];
  initialSubTab?: 'guided' | 'examen' | 'wall';
  isSignedIn: boolean;
  isOwner: boolean;
  currentUid?: string;
  onSignIn: () => void;
  onSaveItem: (item: Omit<ContentItem, 'createdAt' | 'updatedAt'>, isNew: boolean) => Promise<void>;
  onDeleteItem: (item: ContentItem) => Promise<void>;
  prayerRequests: PrayerRequestItem[];
  amenCounts: Record<string, number>;
  myAmens: Record<string, boolean>;
  onSubmitPrayer: (body: string, category: PrayerCategory, isAnonymous: boolean) => Promise<void>;
  onToggleAmen: (requestId: string) => Promise<void>;
  onDeletePrayer: (requestId: string) => Promise<void>;
  onSaveStandaloneJournal: (note: string, mood: JournalMood) => Promise<void>;
  onOpenBibleRef?: (target: BibleRefTarget) => void;
}

const PRAYER_CATEGORIES: { id: PrayerCategory; label: string }[] = [
  { id: 'thanksgiving', label: 'Thanksgiving' },
  { id: 'healing', label: 'Healing' },
  { id: 'guidance', label: 'Guidance' },
  { id: 'family', label: 'Family' },
  { id: 'world', label: 'World' },
  { id: 'other', label: 'Other' },
];

export function PrayerAndJournalView({
  items,
  initialSubTab,
  isSignedIn,
  isOwner,
  currentUid,
  onSignIn,
  onSaveItem,
  onDeleteItem,
  prayerRequests,
  amenCounts,
  myAmens,
  onSubmitPrayer,
  onToggleAmen,
  onDeletePrayer,
  onSaveStandaloneJournal,
  onOpenBibleRef,
}: PrayerAndJournalViewProps) {
  const [subTab, setSubTab] = useState<'guided' | 'examen' | 'wall'>(initialSubTab || 'guided');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState<PrayerCategory>('guidance');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (initialSubTab) {
      setSubTab(initialSubTab);
    }
  }, [initialSubTab]);

  const handlePrayerSubmit = async () => {
    if (!isSignedIn) {
      onSignIn();
      return;
    }
    if (body.trim().length < 5) return;
    setSubmitting(true);
    try {
      await onSubmitPrayer(body.trim(), category, isAnonymous);
      setBody('');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6 pb-20">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
          Prayer
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Daily Prayer, Daily Examen, and community prayer wall.
        </p>
      </div>

      {/* Horizontal scrollable sub-navigation tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/70 rounded-xl w-fit max-w-full overflow-x-auto no-scrollbar">
        {[
          { id: 'guided', label: 'Daily Prayer' },
          { id: 'examen', label: 'Daily Examen' },
          { id: 'wall', label: `Prayer Wall (${prayerRequests.length})` },
        ].map((tab) => (
          <button
            key={tab.id}
            onClick={() => setSubTab(tab.id as typeof subTab)}
            className={`px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              subTab === tab.id
                ? 'bg-white dark:bg-[#1c212b] text-[#1f1f1f] dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Empty owner-upload 6-stage Daily Prayer template */}
      {subTab === 'guided' && (
        <GuidedPrayerView
          items={items}
          isOwner={isOwner}
          currentUid={currentUid}
          onSaveItem={onSaveItem}
          onDeleteItem={onDeleteItem}
          onSaveToJournal={onSaveStandaloneJournal}
          onOpenBibleRef={onOpenBibleRef}
        />
      )}

      {/* Empty owner-upload continuous Daily Examen template */}
      {subTab === 'examen' && (
        <ExamenView
          items={items}
          isOwner={isOwner}
          currentUid={currentUid}
          onSaveItem={onSaveItem}
          onDeleteItem={onDeleteItem}
          onSaveToJournal={onSaveStandaloneJournal}
          onOpenBibleRef={onOpenBibleRef}
        />
      )}

      {/* Community Prayer Wall (requires internet + sign-in to post) */}
      {subTab === 'wall' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5">
            <div className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
              <h2 className="font-display text-base font-semibold">Share a Prayer Request</h2>
              <textarea
                rows={4}
                maxLength={1000}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Write a prayer request or praise report for the community..."
                className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none"
              />
              <div className="flex flex-wrap gap-1.5">
                {PRAYER_CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCategory(c.id)}
                    className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                      category === c.id
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center justify-between pt-1">
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isAnonymous}
                    onChange={(e) => setIsAnonymous(e.target.checked)}
                    className="h-4 w-4 rounded accent-[var(--accent)]"
                  />
                  Post anonymously
                </label>
                <button
                  onClick={() => void handlePrayerSubmit()}
                  disabled={submitting || (isSignedIn && body.trim().length < 5)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-5 py-2 text-xs font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-45 transition-colors"
                >
                  <Send className="h-3.5 w-3.5" />
                  {isSignedIn ? (submitting ? 'Posting...' : 'Post Request') : 'Sign In to Post'}
                </button>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-3">
            {prayerRequests.length > 0 ? (
              prayerRequests.map((req) => {
                const prayed = Boolean(myAmens[req.id]);
                const count = amenCounts[req.id] || 0;
                const canDelete = isOwner || (currentUid && req.authorId === currentUid);
                return (
                  <div
                    key={req.id}
                    className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <div>
                        <span className="font-medium text-[#1f1f1f] dark:text-white">
                          {req.isAnonymous ? 'Anonymous' : req.authorName}
                        </span>
                        <span className="mx-1.5">·</span>
                        <span className="capitalize">{req.category}</span>
                      </div>
                      {canDelete && (
                        <button
                          onClick={() => void onDeletePrayer(req.id)}
                          className="p-1 text-slate-400 hover:text-red-500 transition-colors"
                          aria-label="Delete prayer request"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="mt-2.5 text-sm leading-relaxed whitespace-pre-wrap">
                      <ScriptureText text={req.body} onOpenBibleRef={onOpenBibleRef} />
                    </p>
                    <div className="mt-4">
                      <button
                        onClick={() => (isSignedIn ? void onToggleAmen(req.id) : onSignIn())}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                          prayed
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                            : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
                        }`}
                      >
                        <Heart className={`h-3.5 w-3.5 ${prayed ? 'fill-current' : ''}`} />
                        {prayed ? 'Prayed' : 'I prayed'}
                        {count > 0 && <span className="tabular-nums ml-0.5">({count})</span>}
                      </button>
                    </div>
                  </div>
                );
              })
            ) : (
              <div className="rounded-3xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center text-sm text-slate-500">
                No prayer requests loaded yet. Connect online to view or share with the community.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
