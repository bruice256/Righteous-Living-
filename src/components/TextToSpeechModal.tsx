import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  X,
  Volume2,
  Download,
  Play,
  Pause,
  Square,
  Upload,
  Loader2,
  Sparkles,
  Trash2,
  AlertCircle,
  Zap,
} from 'lucide-react';
import { base64ToUint8, mergeWavBuffers, splitTextIntoTtsChunks } from '../lib/wavMerge';
import { downloadBlobFile } from '../lib/exportDocs';
import { formatBytes } from '../types';

interface TextToSpeechModalProps {
  open: boolean;
  onClose: () => void;
  onNotice?: (msg: string) => void;
}

const MAX_CHARS = 900_000;

const VOICES = [
  { id: 'Kore', label: 'Kore', desc: 'Warm, clear female narrator' },
  { id: 'Puck', label: 'Puck', desc: 'Bright, energetic storyteller' },
  { id: 'Charon', label: 'Charon', desc: 'Deep, calm authoritative male' },
  { id: 'Fenrir', label: 'Fenrir', desc: 'Rich, resonant dramatic male' },
  { id: 'Zephyr', label: 'Zephyr', desc: 'Gentle, serene soothing voice' },
];

const LANGUAGES = [
  { id: 'en-US', label: 'English (US)' },
  { id: 'en-GB', label: 'English (UK)' },
  { id: 'sw-KE', label: 'Kiswahili' },
  { id: 'fr-FR', label: 'French' },
  { id: 'es-ES', label: 'Spanish' },
  { id: 'pt-BR', label: 'Portuguese' },
  { id: 'ar-SA', label: 'Arabic' },
  { id: 'de-DE', label: 'German' },
  { id: 'hi-IN', label: 'Hindi' },
];

export function TextToSpeechModal({ open, onClose, onNotice }: TextToSpeechModalProps) {
  const [text, setText] = useState('');
  const [title, setTitle] = useState('Righteous-Living-Speech');
  const [voice, setVoice] = useState('Kore');
  const [language, setLanguage] = useState('en-US');
  const [model, setModel] = useState<'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts'>(
    'gemini-3.8-flash-lite-tts',
  );
  const [style, setStyle] = useState('Warm, natural, clear human narration with gentle pacing');
  const [concurrency, setConcurrency] = useState(2);
  const [chunkSize, setChunkSize] = useState(800);
  const [playbackRate, setPlaybackRate] = useState(1);

  const [generating, setGenerating] = useState(false);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const cancelledRef = useRef(false);

  const [totalChunks, setTotalChunks] = useState(0);
  const [doneChunks, setDoneChunks] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  const [audioUrl, setAudioUrl] = useState<string>('');
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate, audioUrl]);

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  if (!open) return null;

  const charCount = text.length;
  const estChunks = charCount > 0 ? splitTextIntoTtsChunks(text, chunkSize).length : 0;

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const content = await file.text();
      setText(content.slice(0, MAX_CHARS));
      const base = file.name.replace(/\.[^.]+$/, '');
      if (base) setTitle(base);
      if (content.length > MAX_CHARS) {
        onNotice?.(`Loaded first ${MAX_CHARS.toLocaleString()} characters.`);
      } else {
        onNotice?.(`Loaded ${content.length.toLocaleString()} characters from ${file.name}.`);
      }
    } catch {
      setError('Could not read text from this file.');
    }
  };

  const fetchChunkWithRetry = async (chunkText: string, retries = 2): Promise<Uint8Array> => {
    let lastErr: Error | null = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const res = await fetch('/api/gemini/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: chunkText,
            voice,
            language,
            model,
            style,
          }),
        });
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (res.ok && contentType.startsWith('audio/')) {
          const buf = await res.arrayBuffer();
          if (buf.byteLength < 64) {
            throw new Error('Received empty audio clip. Retrying…');
          }
          return new Uint8Array(buf);
        }
        const rawText = await res.text();
        let errMsg = '';
        if (contentType.includes('application/json') || rawText.trimStart().startsWith('{')) {
          try {
            const data = JSON.parse(rawText) as { audioBase64?: string; error?: string };
            if (res.ok && data.audioBase64) {
              return base64ToUint8(data.audioBase64);
            }
            if (data.error) errMsg = data.error;
          } catch {
            errMsg = `Speech response was truncated (${res.status}). Lower Chunk Size and retry.`;
          }
        } else if (rawText.trimStart().startsWith('<')) {
          errMsg = `Server returned HTML instead of audio (${res.status}). Please refresh and retry.`;
        } else {
          errMsg = rawText.trim().slice(0, 140);
        }
        throw new Error(errMsg || `TTS chunk failed (${res.status}). Please retry.`);
      } catch (err) {
        lastErr = err instanceof Error ? err : new Error('TTS request failed.');
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
        }
      }
    }
    throw lastErr || new Error('Failed to generate speech.');
  };

  const handleGenerate = async () => {
    const trimmed = text.trim();
    if (!trimmed || generating) return;
    if (trimmed.length > MAX_CHARS) {
      setError(`Text exceeds ${MAX_CHARS.toLocaleString()} characters.`);
      return;
    }

    setError(null);
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
      setAudioUrl('');
      setAudioBlob(null);
    }

    const chunks = splitTextIntoTtsChunks(trimmed, chunkSize);
    setTotalChunks(chunks.length);
    setDoneChunks(0);
    setGenerating(true);
    setPaused(false);
    pausedRef.current = false;
    cancelledRef.current = false;
    const startTs = Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.round((Date.now() - startTs) / 100) / 10);
    }, 150);

    try {
      const results: (Uint8Array | null)[] = new Array(chunks.length).fill(null);
      let nextIdx = 0;
      let completed = 0;
      let fatalErr: Error | null = null;

      const worker = async () => {
        while (true) {
          if (cancelledRef.current || fatalErr) return;
          while (pausedRef.current && !cancelledRef.current) {
            await new Promise((r) => setTimeout(r, 200));
          }
          if (cancelledRef.current || fatalErr) return;
          const idx = nextIdx++;
          if (idx >= chunks.length) return;
          try {
            const bytes = await fetchChunkWithRetry(chunks[idx]);
            results[idx] = bytes;
            completed++;
            setDoneChunks(completed);
          } catch (err) {
            fatalErr = err instanceof Error ? err : new Error('Speech synthesis error.');
            return;
          }
        }
      };

      const workerCount = Math.min(Math.max(1, concurrency), chunks.length);
      await Promise.all(Array.from({ length: workerCount }, () => worker()));

      if (cancelledRef.current) {
        onNotice?.('Speech generation stopped.');
        return;
      }
      if (fatalErr) throw fatalErr;

      const validBuffers = results.filter((r): r is Uint8Array => r !== null);
      if (validBuffers.length === 0) throw new Error('No audio chunks were produced.');

      const mergedBlob = mergeWavBuffers(validBuffers);
      const url = URL.createObjectURL(mergedBlob);
      setAudioBlob(mergedBlob);
      setAudioUrl(url);
      onNotice?.(`Realistic speech ready (${formatBytes(mergedBlob.size)})!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate speech.');
    } finally {
      window.clearInterval(timer);
      setGenerating(false);
      setPaused(false);
      pausedRef.current = false;
    }
  };

  const togglePause = () => {
    pausedRef.current = !pausedRef.current;
    setPaused(pausedRef.current);
  };

  const handleCancel = () => {
    cancelledRef.current = true;
    pausedRef.current = false;
  };

  const handleDownload = () => {
    if (!audioBlob) return;
    const safeName =
      title
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/g, '-')
        .replace(/^-|-$/g, '') || 'speech';
    downloadBlobFile(audioBlob, `${safeName}.wav`);
    onNotice?.(`Downloading ${safeName}.wav`);
  };

  const pct = totalChunks > 0 ? Math.round((doneChunks / totalChunks) * 100) : 0;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#f8f9fc] dark:bg-[#0f1115] text-[#1f1f1f] dark:text-slate-100">
      {/* Header */}
      <header className="flex items-center justify-between gap-3 px-3 sm:px-6 py-3 bg-white dark:bg-[#1a1d24] border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <h2 className="font-display text-base sm:text-lg font-semibold truncate">
              Realistic AI Text-to-Speech
            </h2>
            <p className="text-[11px] text-slate-500 truncate">
              Up to 900,000 chars · High-speed parallel voice synthesis &amp; instant .WAV download
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="h-5 w-5" />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
        <div className="max-w-4xl mx-auto space-y-5">
          {/* Text Input */}
          <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Audio filename"
                className="font-display text-base font-semibold bg-transparent focus:outline-none border-b border-transparent focus:border-[var(--accent)]"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-3 py-1.5 text-xs font-medium"
                >
                  <Upload className="h-3.5 w-3.5" />
                  Import .TXT / .MD / .SRT
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.md,.srt,.csv,text/plain"
                  onChange={(e) => void handleImportFile(e)}
                  className="hidden"
                />
                {text && (
                  <button
                    type="button"
                    onClick={() => setText('')}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500"
                    aria-label="Clear text"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            <textarea
              value={text}
              onChange={(e) => setText(e.target.value.slice(0, MAX_CHARS))}
              rows={9}
              placeholder="Paste any book chapter, sermon, prayer, article, or script — up to 900,000 characters. Our engine splits smartly along sentences and generates natural human speech in parallel."
              className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0f1115] p-4 text-sm leading-relaxed focus:border-[var(--accent)] focus:outline-none resize-y"
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 tabular-nums">
              <span>
                <strong>{charCount.toLocaleString()}</strong> / {MAX_CHARS.toLocaleString()} characters
              </span>
              <span>
                {estChunks} smart {estChunks === 1 ? 'chunk' : 'chunks'} ·{' '}
                {concurrency}× parallel speed
              </span>
            </div>
          </section>

          {/* Voice & Settings */}
          <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Voice</label>
                <select
                  value={voice}
                  onChange={(e) => setVoice(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
                >
                  {VOICES.map((v) => (
                    <option key={v.id} value={v.id} className="bg-white dark:bg-[#1a1d24]">
                      {v.label} — {v.desc}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">Language</label>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
                >
                  {LANGUAGES.map((l) => (
                    <option key={l.id} value={l.id} className="bg-white dark:bg-[#1a1d24]">
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Engine Mode
                </label>
                <select
                  value={model}
                  onChange={(e) =>
                    setModel(e.target.value as 'gemini-3.8-flash-lite-tts' | 'gemini-3.8-flash-tts')
                  }
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
                >
                  <option value="gemini-3.8-flash-lite-tts" className="bg-white dark:bg-[#1a1d24]">
                    Flash Lite (Supersonic Speed)
                  </option>
                  <option value="gemini-3.8-flash-tts" className="bg-white dark:bg-[#1a1d24]">
                    Flash HD (Studio Expressive)
                  </option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                Voice Tone &amp; Expression Style
              </label>
              <input
                type="text"
                value={style}
                onChange={(e) => setStyle(e.target.value)}
                placeholder="e.g. Warm reverent pastor, joyful teacher, calm bedtime narrator..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm focus:border-[var(--accent)] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="flex items-center justify-between text-[11px] font-medium text-slate-500 mb-1 tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <Zap className="h-3.5 w-3.5 text-[var(--accent)]" />
                    Parallel Workers
                  </span>
                  <span>{concurrency}×</span>
                </label>
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={1}
                  value={concurrency}
                  onChange={(e) => setConcurrency(Number(e.target.value))}
                  className="md-slider w-full"
                />
              </div>
              <div>
                <label className="flex items-center justify-between text-[11px] font-medium text-slate-500 mb-1 tabular-nums">
                  <span>Chunk Size</span>
                  <span>{chunkSize} chars</span>
                </label>
                <input
                  type="range"
                  min={400}
                  max={2000}
                  step={100}
                  value={chunkSize}
                  onChange={(e) => setChunkSize(Number(e.target.value))}
                  className="md-slider w-full"
                />
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-200">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {generating ? (
              <div className="space-y-3">
                <div className="h-2.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-[var(--accent)] transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                  <span className="inline-flex items-center gap-1.5">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
                    {paused ? 'Paused' : 'Synthesizing'} chunk {doneChunks}/{totalChunks} ({pct}%) · {elapsedSec.toFixed(1)}s
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={togglePause}
                      className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-3 py-1.5 font-medium"
                    >
                      {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                      {paused ? 'Resume' : 'Pause'}
                    </button>
                    <button
                      type="button"
                      onClick={handleCancel}
                      className="inline-flex items-center gap-1 rounded-full bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-200 px-3 py-1.5 font-medium"
                    >
                      <Square className="h-3 w-3 fill-current" />
                      Stop
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={!text.trim()}
                onClick={() => void handleGenerate()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-50 px-6 py-3 text-sm font-medium transition-colors"
              >
                <Sparkles className="h-4 w-4" />
                Generate Realistic Speech
              </button>
            )}
          </section>

          {/* Player & Download */}
          {audioUrl && audioBlob && (
            <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Volume2 className="h-5 w-5 text-[var(--accent)]" />
                  <div>
                    <p className="text-sm font-semibold">{title}.wav</p>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {formatBytes(audioBlob.size)} · Ready to play &amp; save
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] px-4 py-2 text-xs font-medium hover:bg-[var(--accent-hover)]"
                >
                  <Download className="h-4 w-4" />
                  Download .WAV
                </button>
              </div>
              <audio ref={audioRef} src={audioUrl} controls className="w-full" />
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="text-slate-500">Playback Speed</span>
                <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
                  {[0.75, 1, 1.25, 1.5, 2].map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => setPlaybackRate(rate)}
                      className={`px-2.5 py-1 rounded-lg font-medium tabular-nums ${
                        playbackRate === rate ? 'bg-white dark:bg-[#1a1d24] shadow-sm' : 'text-slate-500'
                      }`}
                    >
                      {rate}×
                    </button>
                  ))}
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
