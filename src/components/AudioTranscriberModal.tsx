import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  X,
  Mic,
  Square,
  Upload,
  Sparkles,
  Copy,
  Check,
  FileText,
  FileCode2,
  FileDown,
  Trash2,
  Loader2,
  Clock,
  Users,
  Globe2,
  AlertCircle,
} from 'lucide-react';
import {
  exportTextAsDocx,
  exportTextAsPdf,
  exportTextAsSrt,
  exportTextAsTxt,
} from '../lib/exportDocs';
import { formatBytes } from '../types';

interface AudioTranscriberModalProps {
  open: boolean;
  onClose: () => void;
  onNotice?: (msg: string) => void;
}

const LANGUAGE_HINTS = [
  { id: 'auto', label: 'Auto-detect' },
  { id: 'English', label: 'English' },
  { id: 'Runyankore-Rukiga', label: 'Runyankore-Rukiga' },
  { id: 'Luganda', label: 'Luganda' },
  { id: 'Kiswahili', label: 'Kiswahili' },
  { id: 'French', label: 'French' },
  { id: 'Spanish', label: 'Spanish' },
  { id: 'Arabic', label: 'Arabic' },
  { id: 'Portuguese', label: 'Portuguese' },
  { id: 'German', label: 'German' },
  { id: 'Hindi', label: 'Hindi' },
];

export function AudioTranscriberModal({ open, onClose, onNotice }: AudioTranscriberModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string>('');
  const [includeTimestamps, setIncludeTimestamps] = useState(true);
  const [speakerLabels, setSpeakerLabels] = useState(false);
  const [language, setLanguage] = useState('auto');

  const [isRecording, setIsRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  const [transcribing, setTranscribing] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const elapsedTimerRef = useRef<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [transcript, setTranscript] = useState('');
  const [docTitle, setDocTitle] = useState('Audio Transcript');
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return () => {
      if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (elapsedTimerRef.current) window.clearInterval(elapsedTimerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [audioPreviewUrl]);

  if (!open) return null;

  const setSelectedFile = (next: File | null) => {
    if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
    setFile(next);
    setError(null);
    if (next) {
      setAudioPreviewUrl(URL.createObjectURL(next));
      const base = next.name.replace(/\.[^.]+$/, '').trim();
      if (base) setDocTitle(base);
    } else {
      setAudioPreviewUrl('');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > 31.5 * 1024 * 1024) {
      setError('Audio file exceeds the 31 MB direct upload limit. Trim or compress it to MP3/M4A first.');
      return;
    }
    setSelectedFile(f);
  };

  const startRecording = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const preferred = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const recorder = preferred ? new MediaRecorder(stream, { mimeType: preferred }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const mime = recorder.mimeType || 'audio/webm';
        const ext = mime.includes('mp4') ? 'm4a' : mime.includes('ogg') ? 'ogg' : 'webm';
        const blob = new Blob(chunksRef.current, { type: mime });
        const recorded = new File([blob], `recording-${Date.now()}.${ext}`, { type: mime });
        setSelectedFile(recorded);
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      };
      recorder.start(250);
      recorderRef.current = recorder;
      setIsRecording(true);
      setRecordSec(0);
      timerRef.current = window.setInterval(() => setRecordSec((s) => s + 1), 1000);
    } catch {
      setError('Microphone permission was denied. Allow microphone access in Settings → Permissions Center.');
    }
  };

  const stopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setIsRecording(false);
    try {
      recorderRef.current?.stop();
    } catch {
      // ignore
    }
  };

  const handleTranscribe = async () => {
    if (!file || transcribing) return;
    setError(null);
    setTranscribing(true);
    setElapsedSec(0);
    const startedAt = Date.now();
    elapsedTimerRef.current = window.setInterval(() => {
      setElapsedSec(Math.round((Date.now() - startedAt) / 100) / 10);
    }, 100);

    try {
      const form = new FormData();
      form.append('file', file);
      form.append('includeTimestamps', String(includeTimestamps));
      form.append('speakerLabels', String(speakerLabels));
      form.append('language', language);

      const res = await fetch('/api/gemini/transcribe', {
        method: 'POST',
        body: form,
      });
      const contentType = res.headers.get('content-type') || '';
      const rawText = await res.text();
      let data: { transcript?: string; error?: string } = {};
      if (contentType.includes('application/json') || rawText.trimStart().startsWith('{')) {
        try {
          data = JSON.parse(rawText) as { transcript?: string; error?: string };
        } catch {
          throw new Error(`Invalid server response (${res.status}). Please retry.`);
        }
      } else {
        const snippet = rawText.trim().slice(0, 140);
        throw new Error(
          rawText.trimStart().startsWith('<')
            ? `Server returned a webpage instead of transcript (${res.status}). Please retry after refreshing.`
            : snippet || `Transcription failed (${res.status}). Please retry.`,
        );
      }
      if (!res.ok || !data.transcript) {
        throw new Error(data.error || `Transcription failed (${res.status}). Please try again.`);
      }
      setTranscript(data.transcript);
      onNotice?.('Transcription completed!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to transcribe audio.');
    } finally {
      setTranscribing(false);
      if (elapsedTimerRef.current) {
        window.clearInterval(elapsedTimerRef.current);
        elapsedTimerRef.current = null;
      }
    }
  };

  const handleCopy = async () => {
    if (!transcript.trim()) return;
    try {
      await navigator.clipboard.writeText(transcript);
      setCopied(true);
      onNotice?.('Transcript copied to clipboard.');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Could not copy automatically — select the text and copy manually.');
    }
  };

  const safeSlug = () =>
    (docTitle || 'transcript')
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, '-')
      .replace(/^-|-$/g, '') || 'transcript';

  const handleExport = async (format: 'txt' | 'srt' | 'pdf' | 'docx') => {
    if (!transcript.trim()) return;
    setExporting(format);
    try {
      const name = safeSlug();
      if (format === 'txt') exportTextAsTxt(transcript, `${name}.txt`);
      if (format === 'srt') exportTextAsSrt(transcript, `${name}.srt`);
      if (format === 'pdf') exportTextAsPdf(docTitle || 'Audio Transcript', transcript, `${name}.pdf`);
      if (format === 'docx') await exportTextAsDocx(docTitle || 'Audio Transcript', transcript, `${name}.docx`);
      onNotice?.(`Exported ${name}.${format}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(null);
    }
  };

  const wordCount = transcript.trim() ? transcript.trim().split(/\s+/).length : 0;
  const fmtTimer = (sec: number) =>
    `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#f8f9fc] dark:bg-[#0f1115] text-[#1f1f1f] dark:text-slate-100">
      {/* Header with Back Arrow & X */}
      <header className="flex items-center justify-between gap-3 px-3 sm:px-6 py-3 bg-white dark:bg-[#1a1d24] border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <h2 className="font-display text-base sm:text-lg font-semibold truncate">
              Ultra-Fast Audio Transcriber
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Any audio/video → clean text, timestamps, SRT, PDF &amp; Word (.docx)
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <X className="h-5 w-5" />
        </button>
      </header>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
        <div className="max-w-4xl mx-auto space-y-5">
          {/* Source Selector */}
          <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-[var(--accent)] px-4 py-6 text-center transition-colors"
              >
                <Upload className="h-6 w-6 text-[var(--accent)]" />
                <div>
                  <p className="text-sm font-medium">Upload Audio / Video File</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    MP3, M4A, WAV, OGG, FLAC, Opus, WebM, MP4 (up to 31 MB)
                  </p>
                </div>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,video/*"
                onChange={handleFileChange}
                className="hidden"
              />

              <button
                type="button"
                onClick={isRecording ? stopRecording : () => void startRecording()}
                className={`flex flex-col items-center justify-center gap-2 rounded-2xl border-2 px-4 py-6 text-center transition-all ${
                  isRecording
                    ? 'border-rose-500 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-200'
                    : 'border-slate-200 dark:border-slate-700 hover:border-[var(--accent)]'
                }`}
              >
                {isRecording ? (
                  <Square className="h-6 w-6 fill-current" />
                ) : (
                  <Mic className="h-6 w-6 text-[var(--accent)]" />
                )}
                <div>
                  <p className="text-sm font-medium tabular-nums">
                    {isRecording ? `Stop Recording (${fmtTimer(recordSec)})` : 'Record Live Microphone'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {isRecording ? 'Tap to finish and prepare audio' : 'Sermons, voice notes, prayers, meetings'}
                  </p>
                </div>
              </button>
            </div>

            {file && (
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{file.name}</p>
                    <p className="text-xs text-slate-500 tabular-nums">
                      {formatBytes(file.size)} · {file.type || 'audio'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedFile(null)}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
                    aria-label="Remove file"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                {audioPreviewUrl && (
                  <audio src={audioPreviewUrl} controls className="w-full h-10" />
                )}
              </div>
            )}

            {/* Options */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <label className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 cursor-pointer">
                <span className="flex items-center gap-2 text-xs font-medium">
                  <Clock className="h-4 w-4 text-[var(--accent)]" />
                  With Timestamps
                </span>
                <input
                  type="checkbox"
                  checked={includeTimestamps}
                  onChange={(e) => setIncludeTimestamps(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
              </label>

              <label className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 cursor-pointer">
                <span className="flex items-center gap-2 text-xs font-medium">
                  <Users className="h-4 w-4 text-[var(--accent)]" />
                  Speaker Labels
                </span>
                <input
                  type="checkbox"
                  checked={speakerLabels}
                  onChange={(e) => setSpeakerLabels(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
              </label>

              <div className="flex items-center gap-2 rounded-2xl border border-slate-200 dark:border-slate-700 px-3 py-1.5">
                <Globe2 className="h-4 w-4 text-[var(--accent)] shrink-0" />
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full bg-transparent text-xs font-medium focus:outline-none"
                >
                  {LANGUAGE_HINTS.map((h) => (
                    <option key={h.id} value={h.id} className="bg-white dark:bg-[#1a1d24]">
                      {h.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {error && (
              <div className="flex items-start justify-between gap-2 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-200">
                <div className="flex items-start gap-2 min-w-0">
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span className="break-words">{error}</span>
                </div>
                {file && !transcribing && (
                  <button
                    type="button"
                    onClick={() => void handleTranscribe()}
                    className="shrink-0 rounded-full bg-rose-600 text-white px-2.5 py-1 text-[11px] font-medium hover:bg-rose-700"
                  >
                    Retry
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleTranscribe()}
              disabled={!file || transcribing}
              className="w-full inline-flex items-center justify-center gap-2 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-50 px-6 py-3 text-sm font-medium transition-colors"
            >
              {transcribing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Transcribing at high speed… {elapsedSec.toFixed(1)}s
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Transcribe Audio Now
                </>
              )}
            </button>
          </section>

          {/* Transcript Editor & Export */}
          <section className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="flex-1 min-w-0">
                <input
                  type="text"
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  placeholder="Transcript title"
                  className="w-full bg-transparent font-display text-base font-semibold focus:outline-none border-b border-transparent focus:border-[var(--accent)] pb-0.5"
                />
                <p className="text-[11px] text-slate-500 tabular-nums mt-0.5">
                  {wordCount} words · {transcript.length.toLocaleString()} characters
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleCopy()}
                  disabled={!transcript.trim()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 px-3 py-1.5 text-xs font-medium transition-colors"
                >
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => setTranscript('')}
                  disabled={!transcript.trim()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 px-3 py-1.5 text-xs font-medium transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clear
                </button>
              </div>
            </div>

            <textarea
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="Your transcribed text will appear here. You can edit it freely before exporting as .srt, .txt, .pdf, or .docx."
              rows={11}
              className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0f1115] p-4 text-sm leading-relaxed focus:border-[var(--accent)] focus:outline-none resize-y"
            />

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                disabled={!transcript.trim() || exporting !== null}
                onClick={() => void handleExport('srt')}
                className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-slate-200 dark:border-slate-700 hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] disabled:opacity-40 px-3 py-2.5 text-xs font-medium transition-colors"
              >
                <FileCode2 className="h-4 w-4 text-[var(--accent)]" />
                {exporting === 'srt' ? 'Exporting…' : 'Export .SRT'}
              </button>
              <button
                type="button"
                disabled={!transcript.trim() || exporting !== null}
                onClick={() => void handleExport('txt')}
                className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-slate-200 dark:border-slate-700 hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] disabled:opacity-40 px-3 py-2.5 text-xs font-medium transition-colors"
              >
                <FileText className="h-4 w-4 text-[var(--accent)]" />
                {exporting === 'txt' ? 'Exporting…' : 'Export .TXT'}
              </button>
              <button
                type="button"
                disabled={!transcript.trim() || exporting !== null}
                onClick={() => void handleExport('pdf')}
                className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-slate-200 dark:border-slate-700 hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] disabled:opacity-40 px-3 py-2.5 text-xs font-medium transition-colors"
              >
                <FileDown className="h-4 w-4 text-[var(--accent)]" />
                {exporting === 'pdf' ? 'Exporting…' : 'Export .PDF'}
              </button>
              <button
                type="button"
                disabled={!transcript.trim() || exporting !== null}
                onClick={() => void handleExport('docx')}
                className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-slate-200 dark:border-slate-700 hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] disabled:opacity-40 px-3 py-2.5 text-xs font-medium transition-colors"
              >
                <FileDown className="h-4 w-4 text-[var(--accent)]" />
                {exporting === 'docx' ? 'Exporting…' : 'Export .DOCX'}
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
