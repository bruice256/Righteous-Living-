import { useState } from 'react';
import { Check, X } from 'lucide-react';
import { CREATOR_PROFILE } from '../types';

export function CreatorSection() {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const activePhoto = CREATOR_PROFILE.gallery[selectedIndex] || CREATOR_PROFILE.gallery[0];

  return (
    <section
      aria-label="About the Host and Vision"
      className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200/80 dark:border-slate-800/80 p-5 sm:p-8"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-stretch">
        {/* Left: Portrait & Interactive Photo Strip */}
        <div className="lg:col-span-5 flex flex-col gap-3">
          <button
            type="button"
            onClick={() => setLightboxOpen(true)}
            className="group relative aspect-[3/4] max-h-[420px] w-full rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-800 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            aria-label={`View photo: ${activePhoto.caption}`}
          >
            <img
              src={activePhoto.url}
              alt={activePhoto.caption}
              referrerPolicy="no-referrer"
              className={`w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02] ${
                activePhoto.isPortrait ? 'object-top' : 'object-center'
              }`}
            />
            <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/75 via-black/30 to-transparent" />
            <p className="absolute bottom-3 left-3.5 right-3.5 text-xs font-medium text-white/95 truncate">
              {activePhoto.caption}
            </p>
          </button>

          <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
            {CREATOR_PROFILE.gallery.map((photo, idx) => {
              const isSelected = idx === selectedIndex;
              return (
                <button
                  key={photo.url}
                  type="button"
                  onClick={() => setSelectedIndex(idx)}
                  aria-label={`Show photo ${idx + 1}: ${photo.caption}`}
                  className={`relative aspect-square rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                    isSelected
                      ? 'ring-2 ring-[var(--accent)] ring-offset-2 ring-offset-white dark:ring-offset-[#1a1d24] opacity-100'
                      : 'opacity-65 hover:opacity-100'
                  }`}
                >
                  <img
                    src={photo.url}
                    alt={photo.caption}
                    referrerPolicy="no-referrer"
                    className={`w-full h-full object-cover ${
                      photo.isPortrait ? 'object-top' : 'object-center'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </div>

        {/* Right: Identity, Affirmation & Core Priorities */}
        <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
          <div>
            <p className="text-xs font-semibold rl-gradient-cool inline-block">
              Host &amp; Vision · {CREATOR_PROFILE.handle}
            </p>
            <h2 className="mt-2 font-display text-2xl sm:text-3xl font-extrabold tracking-tight rl-gradient-brand text-balance">
              {CREATOR_PROFILE.name}
            </h2>
            <p className="mt-3 font-reading-serif text-lg sm:text-xl italic leading-relaxed rl-gradient-warm font-medium">
              &ldquo;{CREATOR_PROFILE.affirmation}&rdquo;
            </p>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              <span className="font-bold rl-gradient-rainbow">
                {CREATOR_PROFILE.motivation}
              </span>
              <span aria-hidden="true"> · </span>
              <span>The journey continues — daily faith, grace, and purpose.</span>
            </p>
          </div>

          <div className="border-t border-slate-100 dark:border-slate-800 pt-5 space-y-3.5">
            <h3 className="font-display text-sm font-bold rl-gradient-cool inline-block">
              What I Prioritize
            </h3>
            <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2.5">
              {CREATOR_PROFILE.priorities.map((priority, idx) => {
                const colors = [
                  'text-rose-500 dark:text-rose-400',
                  'text-orange-500 dark:text-orange-400',
                  'text-amber-500 dark:text-amber-400',
                  'text-emerald-500 dark:text-emerald-400',
                  'text-teal-500 dark:text-teal-400',
                  'text-blue-500 dark:text-blue-400',
                  'text-purple-500 dark:text-purple-400',
                ];
                const colorClass = colors[idx % colors.length];
                return (
                  <li
                    key={priority}
                    className="flex items-start gap-2.5 text-sm leading-snug text-slate-700 dark:text-slate-200"
                  >
                    <Check
                      className={`h-4 w-4 shrink-0 mt-0.5 ${colorClass}`}
                      aria-hidden="true"
                    />
                    <span>{priority}</span>
                  </li>
                );
              })}
            </ul>
            <p className="pt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              And many more steps rooted in walking closely with Jesus Christ, loving well, and living purposefully every day.
            </p>
          </div>
        </div>
      </div>

      {/* Full-View Photo Lightbox */}
      {lightboxOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={activePhoto.caption}
          onClick={() => setLightboxOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
        >
          <button
            type="button"
            onClick={() => setLightboxOpen(false)}
            aria-label="Close photo preview"
            className="absolute top-4 right-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-lg w-full space-y-3 text-center"
          >
            <img
              src={activePhoto.url}
              alt={activePhoto.caption}
              referrerPolicy="no-referrer"
              className="w-full max-h-[78vh] object-contain rounded-2xl mx-auto"
            />
            <p className="text-sm text-white/90 font-medium">
              {activePhoto.caption}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
