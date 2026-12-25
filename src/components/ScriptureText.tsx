import { useMemo } from 'react';
import { parseBibleRefSegments, type BibleRefTarget } from '../lib/bibleRefParser';

interface ScriptureTextProps {
  text?: string | null;
  onOpenBibleRef?: (target: BibleRefTarget) => void;
  className?: string;
  linkClassName?: string;
  stopPropagation?: boolean;
}

/**
 * Renders any text while turning Bible references (e.g. "John 3:1-6", "Jn 1:1-18", "Psalm 46:10")
 * into crisp clickable links that open directly at that exact verse in the offline Bible reader.
 */
export function ScriptureText({
  text,
  onOpenBibleRef,
  className = '',
  linkClassName = '',
  stopPropagation = true,
}: ScriptureTextProps) {
  const segments = useMemo(() => (text ? parseBibleRefSegments(text) : []), [text]);

  if (!text) return null;
  if (!onOpenBibleRef) {
    return <span className={className}>{text}</span>;
  }

  const defaultLink =
    'inline underline decoration-[var(--accent)]/60 underline-offset-2 font-medium text-[var(--accent)] hover:decoration-[var(--accent)] hover:opacity-85 transition-opacity cursor-pointer';

  return (
    <span className={className}>
      {segments.map((seg, idx) =>
        seg.kind === 'ref' && seg.target ? (
          <button
            key={`${seg.text}-${idx}`}
            type="button"
            onClick={(e) => {
              if (stopPropagation) e.stopPropagation();
              onOpenBibleRef(seg.target!);
            }}
            className={linkClassName || defaultLink}
            title={`Open ${seg.target.label} in Bible`}
          >
            {seg.text}
          </button>
        ) : (
          <span key={idx}>{seg.text}</span>
        ),
      )}
    </span>
  );
}
