import { useState } from 'react';
import { Heart, Trash2, Send, PenLine, Wind, Quote } from 'lucide-react';
import type {
  JournalEntry,
  JournalMood,
  PrayerCategory,
  PrayerRequestItem,
  SavedQuote,
} from '../types';
import { ambientEngine } from '../lib/ambientAudio';
import { ExamenView } from './ExamenView';

interface PrayerAndJournalViewProps {
  isSignedIn: boolean;
  isOwner: boolean;
  currentUid?: string;
  onSignIn: () => void;
  prayerRequests: PrayerRequestItem[];
  amenCounts: Record<string, number>;
  myAmens: Record<string, boolean>;
  onSubmitPrayer: (body: string, category: PrayerCategory, isAnonymous: boolean) => Promise<void>;
  onToggleAmen: (requestId: string) => Promise<void>;
  onDeletePrayer: (requestId: string) => Promise<void>;
  journalEntries: JournalEntry[];
  onSaveStandaloneJournal: (note: string, mood: JournalMood) => Promise<void>;
  onDeleteJournal: (entryId: string) => Promise<void>;
  savedQuotes: SavedQuote[];
  onDeleteQuote: (quoteId: string) => void;
}

const PRAYER_CATEGORIES: { id: PrayerCategory; label: string }[] = [
  { id: 'thanksgiving', label: 'Thanksgiving' },
  { id: 'healing', label: 'Healing' },
  { id: 'guidance', label: 'Guidance' },
  { id: 'family', label: 'Family' },
  { id: 'world', label: 'World' },
  { id: 'other', label: 'Other' },
];

const LECTIO_STEPS = [
  { title: 'Lectio · Read', desc: 'Read a short scripture passage slowly twice, listening for one word or phrase.' },
  { title: 'Meditatio · Reflect', desc: 'Turn that single phrase over gently. Why does it catch your attention today?' },
  { title: 'Oratio · Pray', desc: 'Respond honestly to God from what you noticed — gratitude, longing, or help.' },
  { title: 'Contemplatio · Rest', desc: 'Sit quietly for one minute without words, resting in God’s presence.' },
];

export function PrayerAndJournalView({
  isSignedIn,
  isOwner,
  currentUid,
  onSignIn,
  prayerRequests,
  amenCounts,
  myAmens,
  onSubmitPrayer,
  onToggleAmen,
  onDeletePrayer,
  journalEntries,
  onSaveStandaloneJournal,
  onDeleteJournal,
  savedQuotes,
  onDeleteQuote,
}: PrayerAndJournalViewProps) {
  const [subTab, setSubTab] = useState<'examen' | 'breathe' | 'journal' | 'quotes' | 'wall'>('examen');
  const [body, setBody] = useState('');
  const [category, setCategory] = useState<PrayerCategory>('guidance');
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [jNote, setJNote] = useState('');
  const [jMood, setJMood] = useState<JournalMood>('peaceful');
  const [savingJournal, setSavingJournal] = useState(false);

  const [breathActive, setBreathActive] = useState(false);
  const [breathPhase, setBreathPhase] = useState<'Inhale' | 'Hold' | 'Exhale'>('Inhale');
  const [breathTimerId, setBreathTimerId] = useState<number | null>(null);

  const toggleBreath = () => {
    if (breathActive) {
      if (breathTimerId) window.clearInterval(breathTimerId);
      setBreathTimerId(null);
      setBreathActive(false);
      ambientEngine.stop();
      return;
    }
    setBreathActive(true);
    setBreathPhase('Inhale');
    ambientEngine.playBell();
    ambientEngine.start('warm_pad', 0.2);
    let step = 0;
    const id = window.setInterval(() => {
      step = (step + 1) % 3;
      setBreathPhase(step === 0 ? 'Inhale' : step === 1 ? 'Hold' : 'Exhale');
      if (step === 0) ambientEngine.playBell();
    }, 4000);
    setBreathTimerId(id);
  };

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

  const handleJournalSubmit = async () => {
    if (!jNote.trim()) return;
    setSavingJournal(true);
    try {
      await onSaveStandaloneJournal(jNote.trim(), jMood);
      setJNote('');
    } finally {
      setSavingJournal(false);
    }
  };

  return (
    <div className="space-y-6 pb-20">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
          Prayer & Reflection
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
          Daily Examen, Breath & Lectio Divina, offline journal, saved quotes, and community prayer wall.
        </p>
      </div>

      {/* Horizontal scrollable sub-navigation tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/70 rounded-xl w-fit max-w-full overflow-x-auto no-scrollbar">
        {[
          { id: 'examen', label: 'Daily Examen' },
          { id: 'breathe', label: 'Breath & Lectio' },
          { id: 'journal', label: `Journal (${journalEntries.length})` },
          { id: 'quotes', label: `Quotes (${savedQuotes.length})` },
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

      {/* Daily Examen (Works 100% offline!) */}
      {subTab === 'examen' && (
        <ExamenView onSaveToJournal={onSaveStandaloneJournal} />
      )}

      {/* Breath Prayer + Lectio Divina Guide (Works 100% offline!) */}
      {subTab === 'breathe' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-8 text-center">
            <div className="mx-auto mb-6 relative flex h-44 w-44 items-center justify-center">
              <div
                className="absolute inset-0 rounded-full bg-[var(--accent-soft)] transition-transform duration-[3800ms] ease-in-out"
                style={{
                  transform: breathActive
                    ? breathPhase === 'Inhale'
                      ? 'scale(1.08)'
                      : breathPhase === 'Hold'
                        ? 'scale(1.08)'
                        : 'scale(0.72)'
                    : 'scale(0.85)',
                }}
              />
              <div className="relative z-10 flex flex-col items-center">
                <Wind className="h-6 w-6 text-[var(--accent)] mb-1" />
                <span className="font-display text-xl font-semibold">
                  {breathActive ? breathPhase : 'Be Still'}
                </span>
                <span className="text-xs text-slate-500 mt-1">
                  {breathActive ? '4 seconds' : '4 · 4 · 4 rhythm'}
                </span>
              </div>
            </div>

            <p className="font-reading-serif text-lg leading-relaxed text-slate-700 dark:text-slate-300">
              {breathPhase === 'Inhale' && '“Be still, and know...”'}
              {breathPhase === 'Hold' && '“...that I am...”'}
              {breathPhase === 'Exhale' && '“...God.” (Psalm 46:10)'}
            </p>

            <button
              onClick={toggleBreath}
              className="mt-7 rounded-full bg-[var(--accent)] px-8 py-3 text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] transition-colors"
            >
              {breathActive ? 'Stop Session' : 'Begin Breath Prayer'}
            </button>
          </div>

          <div className="lg:col-span-6 rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-4">
            <h2 className="font-display text-lg font-semibold">Lectio Divina Guide</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              A slow four-movement Christian practice for listening to scripture — available offline anytime.
            </p>
            <div className="space-y-3 pt-1">
              {LECTIO_STEPS.map((st, i) => (
                <div key={st.title} className="rounded-2xl bg-[var(--surface-tint)] p-4">
                  <p className="text-xs font-semibold text-[var(--accent)]">
                    0{i + 1}. {st.title}
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                    {st.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Journal (Works offline via localStorage, syncs to Firestore when signed in!) */}
      {subTab === 'journal' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5">
            <div className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <PenLine className="h-4 w-4 text-[var(--accent)]" />
                  <h2 className="font-display text-base font-semibold">New Reflection</h2>
                </div>
                <span className="text-[11px] text-slate-500">
                  {isSignedIn ? 'Cloud + Offline' : 'Offline on device'}
                </span>
              </div>
              <textarea
                rows={5}
                maxLength={4000}
                value={jNote}
                onChange={(e) => setJNote(e.target.value)}
                placeholder="Record gratitude, answered prayers, or thoughts from today's reading..."
                className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none"
              />
              <div className="flex flex-wrap gap-1.5">
                {(['peaceful', 'grateful', 'hopeful', 'seeking', 'heavy'] as JournalMood[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setJMood(m)}
                    className={`rounded-full px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                      jMood === m
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                        : 'bg-slate-100 dark:bg-slate-800'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <button
                onClick={() => void handleJournalSubmit()}
                disabled={savingJournal || !jNote.trim()}
                className="w-full rounded-full bg-[var(--accent)] py-2.5 text-sm font-medium text-[var(--accent-fg)] disabled:opacity-45 hover:bg-[var(--accent-hover)] transition-colors"
              >
                {savingJournal ? 'Saving...' : 'Save Private Note'}
              </button>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-3">
            {journalEntries.length > 0 ? (
              journalEntries.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5"
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <div>
                      {entry.mood && <span className="capitalize font-medium text-[var(--accent)]">{entry.mood}</span>}
                      {entry.contentTitle && (
                        <>
                          <span className="mx-1.5">·</span>
                          <span>{entry.contentTitle}</span>
                        </>
                      )}
                    </div>
                    <button
                      onClick={() => void onDeleteJournal(entry.id)}
                      className="p-1 text-slate-400 hover:text-red-500 transition-colors"
                      aria-label="Delete journal entry"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="mt-2 font-reading-serif text-base leading-relaxed whitespace-pre-wrap">
                    {entry.note}
                  </p>
                </div>
              ))
            ) : (
              <div className="rounded-3xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center text-sm text-slate-500">
                Your reflection journal is empty. Notes saved here, in Daily Examen, or inside the player work offline and stay private.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Saved Quotes / Verse Bank (100% offline!) */}
      {subTab === 'quotes' && (
        <div className="space-y-3">
          {savedQuotes.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {savedQuotes.map((q) => (
                <div
                  key={q.id}
                  className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <Quote className="h-5 w-5 text-[var(--accent)] opacity-70 mb-2" />
                    <p className="font-reading-serif text-base sm:text-lg leading-relaxed">
                      “{q.text}”
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <span className="truncate">
                      {q.sourceTitle}
                      {q.scriptureRef ? ` · ${q.scriptureRef}` : ''}
                    </span>
                    <button
                      onClick={() => onDeleteQuote(q.id)}
                      className="p-1 text-slate-400 hover:text-red-500 transition-colors shrink-0"
                      aria-label="Remove saved quote"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-3xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center text-sm text-slate-500">
              No saved verses or quotes yet. While playing any session, tap <strong>Save Quote</strong> on any synced line to keep it here offline.
            </div>
          )}
        </div>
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
                    <p className="mt-2.5 text-sm leading-relaxed whitespace-pre-wrap">{req.body}</p>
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
