import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, ChevronLeft, ChevronRight, RotateCcw, Sparkles, Volume2, VolumeX } from 'lucide-react';
import type { JournalMood } from '../types';
import { ambientEngine } from '../lib/ambientAudio';

interface ExamenStep {
  step: number;
  title: string;
  scripture: string;
  prompt: string;
  guidance: string;
}

const EXAMEN_STEPS: ExamenStep[] = [
  {
    step: 1,
    title: 'Become Aware of God’s Presence',
    scripture: '“The Lord is near to all who call on Him.” — Psalm 145:18',
    prompt: 'Take two slow breaths. Notice the room around you and know that you are held in grace.',
    guidance: 'Let go of the pressure to fix or evaluate anything yet. Simply arrive.',
  },
  {
    step: 2,
    title: 'Review the Day with Gratitude',
    scripture: '“Give thanks in all circumstances.” — 1 Thessalonians 5:18',
    prompt: 'Walk through the day from waking until now. Name two or three small gifts you received.',
    guidance: 'A warm cup, a kind text, a moment of laughter, quiet strength to get through.',
  },
  {
    step: 3,
    title: 'Notice Your Emotions',
    scripture: '“Search me, O God, and know my heart.” — Psalm 139:23',
    prompt: 'Which moment gave you the most peace or energy? Which moment drained or unsettled you?',
    guidance: 'Pay gentle attention without judgment. Every feeling carries an invitation.',
  },
  {
    step: 4,
    title: 'Choose One Moment & Pray',
    scripture: '“His mercies are new every morning.” — Lamentations 3:23',
    prompt: 'Offer a short prayer of praise, honesty, or forgiveness about that single moment.',
    guidance: 'Speak plainly, as you would with a trusted friend who loves you completely.',
  },
  {
    step: 5,
    title: 'Look Toward Tomorrow',
    scripture: '“Your word is a lamp for my feet.” — Psalm 119:105',
    prompt: 'What grace or courage do you want to ask for as you step into tomorrow?',
    guidance: 'Close with a quiet Amen, trusting the night and tomorrow into God’s hands.',
  },
];

interface ExamenViewProps {
  onSaveToJournal: (note: string, mood: JournalMood) => Promise<void>;
}

export function ExamenView({ onSaveToJournal }: ExamenViewProps) {
  const [idx, setIdx] = useState(0);
  const [answers, setAnswers] = useState<string[]>(['', '', '', '', '']);
  const [soundOn, setSoundOn] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  const current = EXAMEN_STEPS[idx];

  const toggleSound = () => {
    if (soundOn) {
      ambientEngine.stop();
      setSoundOn(false);
    } else {
      ambientEngine.playBell();
      ambientEngine.start('dawn_chime', 0.22);
      setSoundOn(true);
    }
  };

  const goStep = (next: number) => {
    const clamped = Math.max(0, Math.min(EXAMEN_STEPS.length - 1, next));
    setIdx(clamped);
    if (soundOn) ambientEngine.playBell();
  };

  const handleSave = async () => {
    const lines = EXAMEN_STEPS.map((st, i) =>
      answers[i].trim() ? `${st.step}. ${st.title}\n${answers[i].trim()}` : '',
    ).filter(Boolean);
    const fullNote = lines.length
      ? `Daily Examen\n\n${lines.join('\n\n')}`
      : 'Completed the 5-step Daily Examen in quiet reflection.';
    setSaving(true);
    try {
      await onSaveToJournal(fullNote, 'grateful');
      setSaved(true);
      if (soundOn) {
        ambientEngine.playBell();
        ambientEngine.stop();
        setSoundOn(false);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setIdx(0);
    setAnswers(['', '', '', '', '']);
    setSaved(false);
  };

  return (
    <div className="max-w-2xl mx-auto rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-[var(--accent)]">
            Ignatian Evening Review · Step {current.step} of {EXAMEN_STEPS.length}
          </p>
          <h2 className="mt-0.5 font-display text-xl font-semibold">Daily Examen</h2>
        </div>
        <button
          onClick={toggleSound}
          className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium transition-colors ${
            soundOn
              ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
              : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700'
          }`}
        >
          {soundOn ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
          {soundOn ? 'Sound On' : 'Chime & Pad'}
        </button>
      </div>

      {/* Step progress dots */}
      <div className="flex items-center gap-2">
        {EXAMEN_STEPS.map((st, i) => (
          <button
            key={st.step}
            onClick={() => goStep(i)}
            aria-label={`Step ${st.step}`}
            className="flex-1 h-1.5 rounded-full transition-colors"
            style={{
              backgroundColor: i <= idx ? 'var(--accent)' : 'rgba(148, 163, 184, 0.25)',
            }}
          />
        ))}
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={current.step}
          initial={{ opacity: 0, x: 12 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -12 }}
          transition={{ duration: 0.2 }}
          className="space-y-4"
        >
          <h3 className="font-display text-lg sm:text-2xl font-semibold tracking-tight">
            {current.step}. {current.title}
          </h3>
          <p className="font-reading-serif italic text-sm sm:text-base text-[var(--accent)]">
            {current.scripture}
          </p>
          <p className="text-sm sm:text-base leading-relaxed text-slate-700 dark:text-slate-200">
            {current.prompt}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {current.guidance}
          </p>
          <textarea
            rows={4}
            value={answers[idx]}
            onChange={(e) => {
              const copy = [...answers];
              copy[idx] = e.target.value;
              setAnswers(copy);
            }}
            placeholder="Optional reflection note (saved privately in your journal)..."
            className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-[#14171d] px-4 py-3 text-sm focus:border-[var(--accent)] focus:outline-none"
          />
        </motion.div>
      </AnimatePresence>

      {saved ? (
        <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2">
            <Check className="h-4 w-4" />
            Examen saved to your journal. Rest in peace tonight.
          </span>
          <button onClick={handleReset} className="inline-flex items-center gap-1 text-xs font-medium underline shrink-0">
            <RotateCcw className="h-3.5 w-3.5" />
            Again
          </button>
        </div>
      ) : (
        <div className="flex items-center justify-between pt-2">
          <button
            onClick={() => goStep(idx - 1)}
            disabled={idx === 0}
            className="inline-flex items-center gap-1 rounded-full px-4 py-2 text-xs sm:text-sm font-medium bg-slate-100 dark:bg-slate-800 disabled:opacity-40 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
          >
            <ChevronLeft className="h-4 w-4" />
            Previous
          </button>

          {idx < EXAMEN_STEPS.length - 1 ? (
            <button
              onClick={() => goStep(idx + 1)}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-5 py-2.5 text-xs sm:text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] transition-colors"
            >
              Next Step
              <ChevronRight className="h-4 w-4" />
            </button>
          ) : (
            <button
              onClick={() => void handleSave()}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-5 py-2.5 text-xs sm:text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-50 transition-colors"
            >
              <Sparkles className="h-4 w-4" />
              {saving ? 'Saving...' : 'Complete & Save Examen'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
