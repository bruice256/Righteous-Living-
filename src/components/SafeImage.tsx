import { useState } from 'react';
import { BookOpen, Headphones, Music, Video, FileText, Sun } from 'lucide-react';
import type { ContentCategory } from '../types';

interface SafeImageProps {
  src?: string;
  alt: string;
  category?: ContentCategory;
  className?: string;
  priority?: boolean;
}

function getFallbackIcon(category?: ContentCategory) {
  switch (category) {
    case 'meditation':
      return Sun;
    case 'song':
      return Music;
    case 'video':
      return Video;
    case 'resource':
      return FileText;
    case 'bible':
    case 'bible_story':
    case 'devotion':
      return BookOpen;
    default:
      return Headphones;
  }
}

export function SafeImage({ src, alt, category, className = '', priority = false }: SafeImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    const Icon = getFallbackIcon(category);
    return (
      <div
        className={`flex items-center justify-center bg-gradient-to-br from-[var(--accent-soft)] via-slate-100 to-slate-200/70 dark:from-[#1f2633] dark:via-[#181c24] dark:to-[#12151c] text-[var(--accent)] ${className}`}
        aria-label={alt}
      >
        <Icon className="h-8 w-8 opacity-75" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
