import type { TranscriptCue } from '../types';

function makeCueId(index: number): string {
  return `cue_${index + 1}_${Math.random().toString(36).slice(2, 6)}`;
}

function parseTimestamp(raw: string): number {
  const clean = raw.trim().replace(',', '.');
  const parts = clean.split(':').map(Number);
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return Number.isFinite(parts[0]) ? parts[0] : 0;
}

function formatSrtTime(sec: number): string {
  const clamped = Math.max(0, sec);
  const h = Math.floor(clamped / 3600);
  const m = Math.floor((clamped % 3600) / 60);
  const s = Math.floor(clamped % 60);
  const ms = Math.round((clamped - Math.floor(clamped)) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

function formatLrcTime(sec: number): string {
  const clamped = Math.max(0, sec);
  const m = Math.floor(clamped / 60);
  const s = Math.floor(clamped % 60);
  const cs = Math.round((clamped - Math.floor(clamped)) * 100);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function parseSrtOrVtt(input: string): TranscriptCue[] {
  const normalized = input.replace(/\r\n/g, '\n').replace(/^WEBVTT[^\n]*\n+/, '').trim();
  if (!normalized) return [];
  const blocks = normalized.split(/\n{2,}/);
  const cues: TranscriptCue[] = [];

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    const timeIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeIdx === -1) continue;
    const [startRaw, endRaw] = lines[timeIdx].split('-->').map((s) => s.trim().split(' ')[0]);
    const text = lines.slice(timeIdx + 1).join(' ').replace(/<[^>]+>/g, '').trim();
    if (!text) continue;
    const startSec = Number(parseTimestamp(startRaw).toFixed(2));
    const endSec = Math.max(startSec + 0.5, Number(parseTimestamp(endRaw).toFixed(2)));
    cues.push({
      id: makeCueId(cues.length),
      startSec,
      endSec,
      text,
    });
  }
  return cues.slice(0, 200);
}

export function parseLrc(input: string): TranscriptCue[] {
  const lines = input.replace(/\r\n/g, '\n').split('\n');
  const raw: { startSec: number; text: string }[] = [];
  const timeRegex = /\[(\d{1,2}:\d{2}(?:\.\d{1,3})?)\]/g;

  for (const line of lines) {
    const matches = [...line.matchAll(timeRegex)];
    if (!matches.length) continue;
    const text = line.replace(timeRegex, '').trim();
    if (!text) continue;
    for (const m of matches) {
      raw.push({
        startSec: Number(parseTimestamp(m[1]).toFixed(2)),
        text,
      });
    }
  }
  raw.sort((a, b) => a.startSec - b.startSec);
  return raw.slice(0, 200).map((item, idx) => ({
    id: makeCueId(idx),
    startSec: item.startSec,
    endSec: idx < raw.length - 1 ? Math.max(item.startSec + 0.5, raw[idx + 1].startSec) : item.startSec + 6,
    text: item.text,
  }));
}

export function parsePlainTextToCues(text: string, totalDurationSec: number): TranscriptCue[] {
  const blocks = text
    .replace(/\r\n/g, '\n')
    .split(/\n{1,}/)
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 200);

  if (!blocks.length) return [];
  const safeDuration = Math.max(totalDurationSec > 0 ? totalDurationSec : blocks.length * 6, blocks.length * 2);
  const totalWords = blocks.reduce((sum, b) => sum + Math.max(3, b.split(/\s+/).length), 0);

  let cursor = 0;
  return blocks.map((line, idx) => {
    // Support optional "Section Label | Actual text" format
    let label: string | undefined;
    let body = line;
    const pipeIdx = line.indexOf('|');
    if (pipeIdx > 0 && pipeIdx < 36) {
      label = line.slice(0, pipeIdx).trim();
      body = line.slice(pipeIdx + 1).trim();
    }
    const weight = Math.max(3, line.split(/\s+/).length);
    const slice = (weight / totalWords) * safeDuration;
    const startSec = Number(cursor.toFixed(2));
    cursor += slice;
    const endSec = idx === blocks.length - 1 ? Number(safeDuration.toFixed(2)) : Number(cursor.toFixed(2));
    return {
      id: makeCueId(idx),
      startSec,
      endSec: Math.max(startSec + 0.5, endSec),
      text: body,
      ...(label ? { label } : {}),
    };
  });
}

export function autoDistributeCues(cues: TranscriptCue[], totalDurationSec: number): TranscriptCue[] {
  if (!cues.length) return [];
  const safeDuration = Math.max(totalDurationSec > 0 ? totalDurationSec : cues.length * 6, cues.length * 2);
  const totalWeight = cues.reduce((sum, c) => sum + Math.max(3, c.text.split(/\s+/).length), 0);
  let cursor = 0;
  return cues.map((cue, idx) => {
    const weight = Math.max(3, cue.text.split(/\s+/).length);
    const startSec = Number(cursor.toFixed(2));
    cursor += (weight / totalWeight) * safeDuration;
    const endSec = idx === cues.length - 1 ? Number(safeDuration.toFixed(2)) : Number(cursor.toFixed(2));
    return {
      ...cue,
      startSec,
      endSec: Math.max(startSec + 0.5, endSec),
    };
  });
}

export function importSubtitleFileContent(fileName: string, rawText: string, durationFallback: number): TranscriptCue[] {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.srt') || lower.endsWith('.vtt')) {
    return parseSrtOrVtt(rawText);
  }
  if (lower.endsWith('.lrc')) {
    return parseLrc(rawText);
  }
  if (rawText.includes('-->')) {
    return parseSrtOrVtt(rawText);
  }
  if (/\[\d{1,2}:\d{2}/.test(rawText)) {
    return parseLrc(rawText);
  }
  return parsePlainTextToCues(rawText, durationFallback);
}

export function exportCuesToSrt(cues: TranscriptCue[]): string {
  return cues
    .map((cue, idx) => {
      const labelPrefix = cue.label ? `[${cue.label}] ` : '';
      return `${idx + 1}\n${formatSrtTime(cue.startSec)} --> ${formatSrtTime(cue.endSec)}\n${labelPrefix}${cue.text}`;
    })
    .join('\n\n');
}

export function exportCuesToLrc(cues: TranscriptCue[], title?: string): string {
  const header = title ? `[ti:${title}]\n` : '';
  const body = cues.map((cue) => `[${formatLrcTime(cue.startSec)}]${cue.text}`).join('\n');
  return header + body;
}

export function exportCuesToTxt(cues: TranscriptCue[], title?: string, scriptureRef?: string): string {
  const parts: string[] = [];
  if (title) parts.push(title);
  if (scriptureRef) parts.push(scriptureRef);
  if (parts.length) parts.push('---');
  for (const cue of cues) {
    if (cue.label) parts.push(`\n[${cue.label}]`);
    parts.push(cue.text);
  }
  return parts.join('\n');
}

export function triggerTextDownload(content: string, fileName: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function findActiveCueIndex(cues: TranscriptCue[], currentTime: number): number {
  if (!cues.length) return -1;
  for (let i = cues.length - 1; i >= 0; i--) {
    if (currentTime >= cues[i].startSec - 0.08) {
      return i;
    }
  }
  return 0;
}
