import { useEffect, useRef, useState } from 'react';
import {
  Upload,
  Plus,
  Trash2,
  Edit3,
  Check,
  Play,
  Pause,
  Wand2,
  FileText,
  Sparkles,
  Lock,
  Eye,
  EyeOff,
  Star,
  Clock,
  ArrowLeft,
  Download,
  Palette,
  Loader2,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  BroadcastMessage,
  BroadcastTag,
  ColorTheme,
  ContentCategory,
  ContentItem,
  MediaType,
  TranscriptCue,
} from '../types';
import {
  CATEGORY_MAP,
  COLOR_THEMES,
  CREATOR_PROFILE,
  GENERATED_IMAGES,
  LIBRARY_CATEGORIES,
  TODAY_CHANNEL_LABELS,
  formatBytes,
  formatTime,
  getTodayIsoDate,
  isTodayEligibleCategory,
  normalizeContentCategory,
} from '../types';
import {
  autoDistributeCues,
  importSubtitleFileContent,
  parsePlainTextToCues,
} from '../lib/transcriptParser';
import {
  auth,
  ensureFreshAuthToken,
  extractFriendlyErrorMessage,
  isOwnerAddress,
  resendVerificationEmail,
} from '../lib/firebase';
import {
  compressCoverImageToDataUrl,
  isFirestoreMediaUrl,
  loadFirestoreMediaBlob,
  probeMediaDuration,
  uploadMediaToFirestore,
} from '../lib/firestoreMedia';
import { resolveMediaLink } from '../lib/mediaLinkResolver';
import { AuthPanel } from './AuthPanel';
import { SafeImage } from './SafeImage';
import { OwnerBroadcastsTab } from './OwnerBroadcastsTab';

interface OwnerStudioViewProps {
  authReady?: boolean;
  isSignedIn: boolean;
  isOwner: boolean;
  userEmail?: string | null;
  emailVerified?: boolean;
  ownerEmail: string;
  onSignIn: () => void;
  onSignOut?: () => void;
  onRefreshUser?: () => Promise<void>;
  onAuthNotice?: (msg: string) => void;
  items: ContentItem[];
  appSettings: AppSettings;
  onSaveItem: (item: Omit<ContentItem, 'createdAt' | 'updatedAt'>, isNew: boolean) => Promise<void>;
  onDeleteItem: (item: ContentItem) => Promise<void>;
  onTogglePublish: (item: ContentItem) => Promise<void>;
  onLoadTemplateStarters: () => Promise<void>;
  onSaveAppSettings: (settings: Omit<AppSettings, 'updatedAt' | 'updatedBy'>) => Promise<void>;
  broadcasts?: BroadcastMessage[];
  broadcastsError?: string;
  initialTab?: 'library' | 'editor' | 'branding' | 'updates';
  onSaveBroadcast?: (
    draft: {
      id: string;
      title: string;
      message: string;
      tag: BroadcastTag;
      actionUrl: string;
      actionLabel: string;
      pinned: boolean;
      authorName: string;
    },
    isNew: boolean,
  ) => Promise<void>;
  onDeleteBroadcast?: (item: BroadcastMessage) => Promise<void>;
  onTogglePinBroadcast?: (item: BroadcastMessage) => Promise<void>;
  onOpenDirectChat?: (uid: string, displayName: string) => void;
}

const PRESET_COVERS = [
  { label: 'Sanctuary Light', url: GENERATED_IMAGES.hero },
  { label: 'Dawn Lake', url: GENERATED_IMAGES.meditation },
  { label: 'Open Book', url: GENERATED_IMAGES.scripture },
  { label: 'Acoustic Worship', url: GENERATED_IMAGES.music },
  { label: 'Sunlit Forest', url: GENERATED_IMAGES.video },
  ...CREATOR_PROFILE.scenicCovers,
];

function createEmptyDraft(ownerUid: string): Omit<ContentItem, 'createdAt' | 'updatedAt'> {
  return {
    id: `item_${Date.now()}`,
    title: '',
    subtitle: '',
    category: 'meditation',
    publishDate: getTodayIsoDate(),
    speaker: '',
    scriptureRef: '',
    summary: '',
    durationSec: 60,
    mediaType: 'audio',
    mediaUrl: '',
    downloadUrl: '',
    coverImageUrl: GENERATED_IMAGES.meditation,
    fileName: '',
    fileSizeBytes: 0,
    mimeType: '',
    cues: [],
    ambientPreset: 'none',
    published: true,
    featured: false,
    showOnToday: false,
    createdBy: ownerUid,
  };
}

export function OwnerStudioView({
  authReady = true,
  isSignedIn,
  isOwner,
  userEmail,
  emailVerified,
  ownerEmail,
  onSignIn,
  onSignOut,
  onRefreshUser,
  onAuthNotice,
  items,
  appSettings,
  onSaveItem,
  onDeleteItem,
  onTogglePublish,
  onLoadTemplateStarters,
  onSaveAppSettings,
  broadcasts = [],
  broadcastsError,
  initialTab,
  onSaveBroadcast,
  onDeleteBroadcast,
  onTogglePinBroadcast,
  onOpenDirectChat,
}: OwnerStudioViewProps) {
  const [studioTab, setStudioTab] = useState<'library' | 'editor' | 'branding' | 'updates'>(initialTab || 'library');

  useEffect(() => {
    if (initialTab) setStudioTab(initialTab);
  }, [initialTab]);
  const [filterCat, setFilterCat] = useState<ContentCategory | 'all'>('all');
  const [editingNew, setEditingNew] = useState(true);
  const [draft, setDraft] = useState<Omit<ContentItem, 'createdAt' | 'updatedAt'>>(() =>
    createEmptyDraft(auth.currentUser?.uid || ''),
  );
  const [rawTextPaste, setRawTextPaste] = useState('');
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadStatus, setUploadStatus] = useState('');
  const uploadAbortRef = useRef<AbortController | null>(null);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState('');
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyMsg, setVerifyMsg] = useState('');

  // Live Tap-to-Sync Studio preview state
  const syncAudioRef = useRef<HTMLMediaElement | null>(null);
  const [syncPlaying, setSyncPlaying] = useState(false);
  const [syncTime, setSyncTime] = useState(0);
  const [tapIndex, setTapIndex] = useState(0);
  const [tapActive, setTapActive] = useState(false);
  const [syncPreviewUrl, setSyncPreviewUrl] = useState('');

  // Resolve firestore:// preview URL for Tap-to-Sync audio/video inside Owner Studio
  useEffect(() => {
    let active = true;
    let objectUrl = '';
    if (!draft.mediaUrl) {
      setSyncPreviewUrl('');
      return;
    }
    if (isFirestoreMediaUrl(draft.mediaUrl)) {
      void loadFirestoreMediaBlob(draft.mediaUrl, draft.mimeType)
        .then(({ blob }) => {
          if (!active) return;
          objectUrl = URL.createObjectURL(blob);
          setSyncPreviewUrl(objectUrl);
        })
        .catch(() => {
          if (active) setSyncPreviewUrl('');
        });
    } else {
      setSyncPreviewUrl(draft.mediaUrl);
    }
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [draft.mediaUrl, draft.mimeType]);

  // Branding draft
  const [brandDraft, setBrandDraft] = useState<AppSettings>(appSettings);
  useEffect(() => {
    setBrandDraft(appSettings);
  }, [appSettings]);

  const cues = draft.cues || [];

  // Keyboard Spacebar stamping while Live Tap-to-Sync is active
  useEffect(() => {
    if (!tapActive) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) {
        e.preventDefault();
        stampCurrentCue();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!authReady) {
    return (
      <div className="max-w-md mx-auto py-20 px-4 flex flex-col items-center justify-center text-center gap-3">
        <Loader2 className="h-7 w-7 animate-spin text-[var(--accent)]" />
        <p className="text-sm text-slate-600 dark:text-slate-400">Restoring your session…</p>
      </div>
    );
  }

  if (!isSignedIn) {
    return (
      <div className="max-w-md mx-auto py-8 sm:py-14 px-2 space-y-6">
        <div className="text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
            <Lock className="h-7 w-7" />
          </div>
          <h1 className="font-display text-2xl font-semibold">Owner Content Studio</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
            Sign in directly inside this app to upload audio, video, PDFs, and align text with audio.
          </p>
        </div>
        <div className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 sm:p-6">
          <AuthPanel
            defaultEmail={ownerEmail}
            onGoogleSignIn={onSignIn}
            onSuccess={(msg) => onAuthNotice?.(msg)}
          />
        </div>
      </div>
    );
  }

  if (!isOwner && isOwnerAddress(userEmail) && !emailVerified) {
    return (
      <div className="max-w-md mx-auto py-12 px-4 text-center space-y-4">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300">
          <Lock className="h-7 w-7" />
        </div>
        <h1 className="font-display text-2xl font-semibold">Verify Your Owner Email</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          We sent a verification link to <strong>{userEmail}</strong>. Open Gmail, tap the link once, then come back and tap <strong>I&apos;ve Verified</strong> to unlock Owner Studio permanently.
        </p>
        {verifyMsg && (
          <p className="text-xs text-[var(--accent)] font-medium">{verifyMsg}</p>
        )}
        <div className="flex flex-col gap-2.5 pt-2">
          <button
            onClick={async () => {
              setVerifyBusy(true);
              setVerifyMsg('');
              try {
                await onRefreshUser?.();
                setVerifyMsg('Checked! If you tapped the link already, Studio will unlock automatically.');
              } finally {
                setVerifyBusy(false);
              }
            }}
            disabled={verifyBusy}
            className="w-full rounded-full bg-[var(--accent)] px-6 py-2.5 text-sm font-medium text-[var(--accent-fg)] disabled:opacity-50"
          >
            {verifyBusy ? 'Checking...' : "I've Verified — Unlock Studio"}
          </button>
          <button
            onClick={async () => {
              setVerifyBusy(true);
              try {
                await resendVerificationEmail();
                setVerifyMsg('Verification email re-sent! Check your inbox and spam folder.');
              } catch {
                setVerifyMsg('Please wait a minute before resending.');
              } finally {
                setVerifyBusy(false);
              }
            }}
            disabled={verifyBusy}
            className="w-full rounded-full bg-slate-100 dark:bg-slate-800 px-6 py-2.5 text-sm font-medium"
          >
            Resend Verification Email
          </button>
          {onSignOut && (
            <button onClick={onSignOut} className="text-xs text-slate-500 hover:underline pt-1">
              Sign out
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!isOwner) {
    return (
      <div className="max-w-lg mx-auto py-16 px-4 text-center">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
          <Lock className="h-7 w-7" />
        </div>
        <h1 className="font-display text-2xl font-semibold">Owner Access Only</h1>
        <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
          You are signed in as <strong>{userEmail}</strong>. Content uploads and template branding are locked to the app owner (<strong>{ownerEmail}</strong>).
        </p>
        {onSignOut && (
          <button
            onClick={onSignOut}
            className="mt-5 rounded-full bg-slate-100 dark:bg-slate-800 px-5 py-2 text-xs font-medium hover:bg-slate-200 dark:hover:bg-slate-700"
          >
            Sign out
          </button>
        )}
      </div>
    );
  }

  const startNew = (defaultCategory?: ContentCategory) => {
    const base = createEmptyDraft(auth.currentUser?.uid || '');
    if (defaultCategory) {
      base.category = defaultCategory;
      base.mediaType = CATEGORY_MAP[defaultCategory].defaultMediaType;
      base.coverImageUrl = CATEGORY_MAP[defaultCategory].defaultCover;
    }
    setDraft(base);
    setRawTextPaste('');
    setEditingNew(true);
    setUploadError('');
    setSaveNotice('');
    setTapActive(false);
    setTapIndex(0);
    setStudioTab('editor');
  };

  const startEdit = (item: ContentItem) => {
    setDraft({
      id: item.id,
      title: item.title,
      subtitle: item.subtitle || '',
      category: normalizeContentCategory(item.category),
      publishDate: item.publishDate,
      speaker: item.speaker || '',
      scriptureRef: item.scriptureRef || '',
      summary: item.summary || '',
      durationSec: item.durationSec || 0,
      mediaType: item.mediaType,
      mediaUrl: item.mediaUrl || '',
      downloadUrl: item.downloadUrl || '',
      coverImageUrl: item.coverImageUrl || CATEGORY_MAP[normalizeContentCategory(item.category)].defaultCover,
      fileName: item.fileName || '',
      fileSizeBytes: item.fileSizeBytes || 0,
      mimeType: item.mimeType || '',
      chunkCount: item.chunkCount || 0,
      cues: item.cues ? item.cues.map((c) => ({ ...c })) : [],
      ambientPreset: item.ambientPreset || 'none',
      published: item.published,
      featured: Boolean(item.featured),
      showOnToday: Boolean(item.showOnToday) && isTodayEligibleCategory(item.category),
      createdBy: item.createdBy,
    });
    setRawTextPaste('');
    setEditingNew(false);
    setUploadError('');
    setSaveNotice('');
    setTapActive(false);
    setTapIndex(0);
    setStudioTab('editor');
  };

  const handleCancelUpload = () => {
    uploadAbortRef.current?.abort();
  };

  const handleMediaFileSelected = async (file: File | undefined) => {
    if (!file) return;
    uploadAbortRef.current?.abort();
    const controller = new AbortController();
    uploadAbortRef.current = controller;

    setUploadError('');
    setUploadingMedia(true);
    setUploadProgress(1);
    setUploadStatus('');
    try {
      const uploaded = await uploadMediaToFirestore(
        file,
        (pct) => setUploadProgress(pct),
        {
          signal: controller.signal,
          onStatus: (status) => setUploadStatus(status),
        },
      );
      let detectedType: MediaType = draft.mediaType;
      if (uploaded.mimeType.startsWith('audio/')) detectedType = 'audio';
      else if (uploaded.mimeType.startsWith('video/')) detectedType = 'video';
      else detectedType = 'document';

      let detectedDuration = draft.durationSec;
      if (detectedType === 'audio' || detectedType === 'video') {
        detectedDuration = await probeMediaDuration(file, detectedType, draft.durationSec, 5000);
      }

      setDraft((prev) => ({
        ...prev,
        mediaType: detectedType,
        mediaUrl: uploaded.mediaUrl,
        downloadUrl: uploaded.downloadUrl,
        fileName: uploaded.fileName,
        fileSizeBytes: uploaded.sizeBytes,
        mimeType: uploaded.mimeType,
        chunkCount: uploaded.chunkCount,
        durationSec: detectedDuration || prev.durationSec,
      }));
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        setUploadError('Upload cancelled. You can choose the file again anytime.');
      } else {
        setUploadError(extractFriendlyErrorMessage(err, 'Upload failed.'));
      }
    } finally {
      if (uploadAbortRef.current === controller) {
        uploadAbortRef.current = null;
      }
      setUploadingMedia(false);
      setUploadProgress(null);
      setUploadStatus('');
    }
  };

  const handleCoverFileSelected = async (file: File | undefined) => {
    if (!file) return;
    setUploadError('');
    setUploadingCover(true);
    try {
      const dataUrl = await compressCoverImageToDataUrl(file);
      setDraft((prev) => ({ ...prev, coverImageUrl: dataUrl }));
    } catch (err) {
      setUploadError(extractFriendlyErrorMessage(err, 'Cover upload failed.'));
    } finally {
      setUploadingCover(false);
    }
  };

  const handleSubtitleFileImport = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const parsed = importSubtitleFileContent(file.name, text, draft.durationSec || 60);
    if (!parsed.length) {
      setUploadError('No valid lines or timestamps found in that file.');
      return;
    }
    setUploadError('');
    setDraft((prev) => ({
      ...prev,
      cues: parsed,
      durationSec: Math.max(prev.durationSec, Math.ceil(parsed[parsed.length - 1].endSec)),
    }));
  };

  const handlePasteToCues = () => {
    if (!rawTextPaste.trim()) return;
    const parsed = parsePlainTextToCues(rawTextPaste, draft.durationSec || 60);
    setDraft((prev) => ({ ...prev, cues: parsed }));
    setRawTextPaste('');
  };

  const handleAutoSpace = () => {
    if (!cues.length) return;
    const targetDur = syncAudioRef.current?.duration && Number.isFinite(syncAudioRef.current.duration)
      ? syncAudioRef.current.duration
      : draft.durationSec || cues.length * 8;
    setDraft((prev) => ({
      ...prev,
      durationSec: Math.round(targetDur),
      cues: autoDistributeCues(prev.cues || [], targetDur),
    }));
  };

  const stampCurrentCue = () => {
    if (!cues.length) return;
    const nowSec = Number((syncAudioRef.current ? syncAudioRef.current.currentTime : syncTime).toFixed(2));
    const idx = Math.min(tapIndex, cues.length - 1);
    const updated = cues.map((c, i) => {
      if (i === idx) {
        return { ...c, startSec: nowSec, endSec: Math.max(nowSec + 1, c.endSec) };
      }
      if (i === idx - 1) {
        return { ...c, endSec: Math.max(c.startSec + 0.5, nowSec) };
      }
      return c;
    });
    setDraft((prev) => ({ ...prev, cues: updated }));
    if (idx < cues.length - 1) {
      setTapIndex(idx + 1);
    } else {
      setTapActive(false);
    }
  };

  const updateCue = (index: number, patch: Partial<TranscriptCue>) => {
    setDraft((prev) => ({
      ...prev,
      cues: (prev.cues || []).map((c, i) => (i === index ? { ...c, ...patch } : c)),
    }));
  };

  const addBlankCue = () => {
    const lastEnd = cues.length > 0 ? cues[cues.length - 1].endSec : 0;
    setDraft((prev) => ({
      ...prev,
      cues: [
        ...(prev.cues || []),
        {
          id: `cue_${Date.now()}`,
          startSec: Number(lastEnd.toFixed(2)),
          endSec: Number((lastEnd + 6).toFixed(2)),
          label: `Section ${(prev.cues || []).length + 1}`,
          text: '',
        },
      ],
    }));
  };

  const removeCue = (index: number) => {
    setDraft((prev) => ({
      ...prev,
      cues: (prev.cues || []).filter((_, i) => i !== index),
    }));
  };

  const handleSave = async () => {
    if (!draft.title.trim()) {
      const msg = 'Please enter a title before saving.';
      setUploadError(msg);
      onAuthNotice?.(msg);
      return;
    }
    setSaving(true);
    setUploadError('');
    setSaveNotice('');
    try {
      await ensureFreshAuthToken(false);
      const cleanCues = (draft.cues || []).filter((c) => c.text.trim().length > 0).slice(0, 200);
      const maxCueEnd = cleanCues.length ? Math.ceil(cleanCues[cleanCues.length - 1].endSec) : 0;
      const safeDuration = Number.isFinite(Number(draft.durationSec)) && Number(draft.durationSec) > 0
        ? Math.round(Number(draft.durationSec))
        : maxCueEnd;
      await onSaveItem(
        {
          ...draft,
          title: draft.title.trim().slice(0, 140),
          subtitle: (draft.subtitle || '').trim().slice(0, 240),
          speaker: (draft.speaker || '').trim().slice(0, 100),
          scriptureRef: (draft.scriptureRef || '').trim().slice(0, 120),
          summary: (draft.summary || '').trim().slice(0, 1500),
          fileName: (draft.fileName || '').slice(0, 200),
          mimeType: (draft.mimeType || '').slice(0, 120),
          chunkCount: Number.isFinite(Number(draft.chunkCount)) ? Math.max(0, Math.min(200, Math.floor(Number(draft.chunkCount)))) : 0,
          durationSec: Math.max(0, Math.min(86400, safeDuration)),
          showOnToday: Boolean(draft.showOnToday) && isTodayEligibleCategory(draft.category),
          cues: cleanCues,
        },
        editingNew,
      );
      setSaveNotice('Saved and published to your app library.');
      setTapActive(false);
      setStudioTab('library');
    } catch (err) {
      const friendly = extractFriendlyErrorMessage(err, 'Could not save session.');
      setUploadError(friendly);
      onAuthNotice?.(friendly);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBranding = async () => {
    setSaving(true);
    setSaveNotice('');
    setUploadError('');
    try {
      await ensureFreshAuthToken(false);
      await onSaveAppSettings({
        appName: brandDraft.appName.trim() || 'Righteous Living',
        tagline: (brandDraft.tagline || '').trim(),
        organization: (brandDraft.organization || '').trim(),
        welcomeMessage: (brandDraft.welcomeMessage || '').trim(),
        announcement: (brandDraft.announcement || '').trim(),
        defaultColorTheme: brandDraft.defaultColorTheme,
        contactUrl: (brandDraft.contactUrl || '').trim(),
      });
      setSaveNotice('Template branding updated for all listeners.');
    } catch (err) {
      setUploadError(extractFriendlyErrorMessage(err, 'Could not update branding.'));
    } finally {
      setSaving(false);
    }
  };

  const studioItems = items.filter((i) => i.category !== 'prayer' && i.category !== 'resource');
  const filteredItems =
    filterCat === 'all'
      ? studioItems
      : studioItems.filter((i) => normalizeContentCategory(i.category) === filterCat);

  return (
    <div className="space-y-6 pb-20 w-full max-w-full min-w-0 overflow-x-clip">
      {/* Studio Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight">
            Owner Studio
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Upload audio, video, PDFs, and align text word-for-word with every session.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => startNew()}
            className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            New Upload
          </button>
        </div>
      </div>

      {/* Studio Segmented Tabs */}
      <div className="grid grid-cols-2 sm:inline-flex sm:w-fit w-full max-w-full items-stretch sm:items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800/70 rounded-xl">
        <button
          onClick={() => setStudioTab('library')}
          className={`min-w-0 px-2.5 sm:px-4 py-2 text-[11px] sm:text-sm font-medium rounded-lg transition-colors text-center leading-snug sm:whitespace-nowrap ${
            studioTab === 'library'
              ? 'bg-white dark:bg-[#1c212b] text-[#1f1f1f] dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-[#1f1f1f] dark:hover:text-white'
          }`}
        >
          Manage Content ({studioItems.length})
        </button>
        <button
          onClick={() => setStudioTab('editor')}
          className={`min-w-0 px-2.5 sm:px-4 py-2 text-[11px] sm:text-sm font-medium rounded-lg transition-colors text-center leading-snug sm:whitespace-nowrap ${
            studioTab === 'editor'
              ? 'bg-white dark:bg-[#1c212b] text-[#1f1f1f] dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-[#1f1f1f] dark:hover:text-white'
          }`}
        >
          Upload & Sync Editor
        </button>
        <button
          onClick={() => setStudioTab('branding')}
          className={`min-w-0 px-2.5 sm:px-4 py-2 text-[11px] sm:text-sm font-medium rounded-lg transition-colors text-center leading-snug sm:whitespace-nowrap ${
            studioTab === 'branding'
              ? 'bg-white dark:bg-[#1c212b] text-[#1f1f1f] dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-400 hover:text-[#1f1f1f] dark:hover:text-white'
          }`}
        >
          Template Branding
        </button>
        {onSaveBroadcast && (
          <button
            onClick={() => setStudioTab('updates')}
            className={`min-w-0 px-2.5 sm:px-4 py-2 text-[11px] sm:text-sm font-medium rounded-lg transition-colors text-center leading-snug sm:whitespace-nowrap ${
              studioTab === 'updates'
                ? 'bg-white dark:bg-[#1c212b] text-[#1f1f1f] dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-[#1f1f1f] dark:hover:text-white'
            }`}
          >
            Updates ({broadcasts.length})
          </button>
        )}
      </div>

      {saveNotice && (
        <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
          <Check className="h-4 w-4 shrink-0" />
          <span>{saveNotice}</span>
        </div>
      )}

      {uploadError && (
        <div className="rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-4 py-3 text-sm text-red-700 dark:text-red-300 max-w-full overflow-hidden break-words leading-relaxed">
          {extractFriendlyErrorMessage(uploadError)}
        </div>
      )}

      {/* TAB 1: Manage Content */}
      {studioTab === 'library' && (
        <div className="space-y-5">
          {/* Category Filter Rail (5 active channels only) */}
          <div className="flex flex-wrap items-center gap-2 max-w-full min-w-0 pb-1">
            <button
              onClick={() => setFilterCat('all')}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                filterCat === 'all'
                  ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                  : 'bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              All ({studioItems.length})
            </button>
            {LIBRARY_CATEGORIES.map((c) => {
              const count = studioItems.filter((i) => normalizeContentCategory(i.category) === c.id).length;
              return (
                <button
                  key={c.id}
                  onClick={() => setFilterCat(c.id)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    filterCat === c.id
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                      : 'bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {c.shortLabel} ({count})
                </button>
              );
            })}
          </div>

          {/* Items Table / Cards */}
          {filteredItems.length > 0 ? (
            <div className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
              {filteredItems.map((item) => {
                const cat = CATEGORY_MAP[normalizeContentCategory(item.category)];
                const onToday = Boolean(item.showOnToday) && isTodayEligibleCategory(item.category);
                return (
                  <div key={item.id} className="flex items-center gap-2.5 px-3 py-2.5 hover:bg-slate-50/70 dark:hover:bg-white/[0.02] transition-colors">
                    <SafeImage
                      src={item.coverImageUrl || cat.defaultCover}
                      alt={item.title}
                      category={item.category}
                      className="h-6 w-6 rounded-md object-cover shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <h3 className="text-xs sm:text-sm font-semibold truncate leading-tight">{item.title}</h3>
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-medium text-[var(--accent)]">{cat.shortLabel}</span>
                        <span>·</span>
                        <span>{item.publishDate}</span>
                        <span>·</span>
                        <span>{item.mediaUrl ? 'Media' : 'Text'}</span>
                        {onToday && (
                          <>
                            <span>·</span>
                            <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400 font-medium">
                              <Star className="h-2.5 w-2.5 fill-current" /> Today
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => void onTogglePublish(item)}
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-medium transition-colors ${
                          item.published
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                        title={item.published ? 'Click to unpublish' : 'Click to publish'}
                      >
                        {item.published ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                        <span className="hidden sm:inline">{item.published ? 'Live' : 'Draft'}</span>
                      </button>
                      <button
                        onClick={() => startEdit(item)}
                        className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                        title="Edit & sync"
                        aria-label={`Edit ${item.title}`}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => void onDeleteItem(item)}
                        className="flex h-7 w-7 items-center justify-center rounded-full text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                        title="Delete item"
                        aria-label={`Delete ${item.title}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-3xl border border-dashed border-slate-300 dark:border-slate-700 p-10 text-center">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                No sessions in this category yet.
              </p>
              <button
                onClick={() => startNew(filterCat === 'all' ? 'meditation' : filterCat)}
                className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-5 py-2 text-xs font-medium text-[var(--accent-fg)]"
              >
                <Plus className="h-3.5 w-3.5" />
                Upload First {filterCat === 'all' ? 'Session' : CATEGORY_MAP[filterCat].shortLabel}
              </button>
            </div>
          )}

        </div>
      )}

      {/* TAB 2: Upload & Sync Editor */}
      {studioTab === 'editor' && (
        <div className="space-y-6">
          <button
            onClick={() => setStudioTab('library')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-[var(--accent)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to content list
          </button>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Form: Metadata & File Upload */}
            <div className="lg:col-span-5 space-y-5">
              <div className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
                <h2 className="font-display text-lg font-semibold">
                  {editingNew ? 'New Daily Content' : 'Edit Content Item'}
                </h2>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    Category
                  </label>
                  <select
                    value={normalizeContentCategory(draft.category)}
                    onChange={(e) => {
                      const cat = e.target.value as ContentCategory;
                      setDraft((prev) => ({
                        ...prev,
                        category: cat,
                        showOnToday: isTodayEligibleCategory(cat) ? prev.showOnToday : false,
                        mediaType: prev.mediaUrl ? prev.mediaType : CATEGORY_MAP[cat].defaultMediaType,
                        coverImageUrl: prev.coverImageUrl || CATEGORY_MAP[cat].defaultCover,
                      }));
                    }}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none"
                  >
                    {LIBRARY_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id} className="bg-white dark:bg-[#1a1d24]">
                        {c.shortLabel}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    Title *
                  </label>
                  <input
                    type="text"
                    maxLength={140}
                    value={draft.title}
                    onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
                    placeholder="e.g. Morning Stillness in Psalm 23"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    Subtitle
                  </label>
                  <input
                    type="text"
                    maxLength={240}
                    value={draft.subtitle || ''}
                    onChange={(e) => setDraft((prev) => ({ ...prev, subtitle: e.target.value }))}
                    placeholder="Short descriptive line"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                      Publish Date
                    </label>
                    <input
                      type="date"
                      value={draft.publishDate}
                      onChange={(e) => setDraft((prev) => ({ ...prev, publishDate: e.target.value }))}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                      Duration (sec)
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={86400}
                      value={draft.durationSec}
                      onChange={(e) => setDraft((prev) => ({ ...prev, durationSec: Number(e.target.value) || 0 }))}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2.5 text-sm tabular-nums focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                      Speaker / Artist
                    </label>
                    <input
                      type="text"
                      maxLength={100}
                      value={draft.speaker || ''}
                      onChange={(e) => setDraft((prev) => ({ ...prev, speaker: e.target.value }))}
                      placeholder="Pastor / Choir name"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                      Scripture Ref
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      value={draft.scriptureRef || ''}
                      onChange={(e) => setDraft((prev) => ({ ...prev, scriptureRef: e.target.value }))}
                      placeholder="e.g. John 14:27"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                    Summary / Notes
                  </label>
                  <textarea
                    rows={3}
                    maxLength={1500}
                    value={draft.summary || ''}
                    onChange={(e) => setDraft((prev) => ({ ...prev, summary: e.target.value }))}
                    placeholder="Overview shown on session card and player"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>

                <div className="space-y-3 pt-1">
                  <label className="inline-flex items-center gap-2 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.published}
                      onChange={(e) => setDraft((prev) => ({ ...prev, published: e.target.checked }))}
                      className="h-4 w-4 rounded accent-[var(--accent)]"
                    />
                    Published (visible to users)
                  </label>
                  {isTodayEligibleCategory(draft.category) ? (
                    <label className="flex items-start gap-2.5 rounded-2xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 text-sm cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(draft.showOnToday)}
                        onChange={(e) => setDraft((prev) => ({ ...prev, showOnToday: e.target.checked }))}
                        className="mt-0.5 h-4 w-4 rounded accent-emerald-600 shrink-0"
                      />
                      <span>
                        <span className="font-medium text-emerald-900 dark:text-emerald-200 block">
                          Show on Today&apos;s page ({TODAY_CHANNEL_LABELS[normalizeContentCategory(draft.category)] || 'Daily Content Channel'})
                        </span>
                        <span className="text-xs text-emerald-700/80 dark:text-emerald-300/80">
                          When checked, this upload displays inside Daily Content Channels on the Today page.
                        </span>
                      </span>
                    </label>
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      This upload appears in the Library. Only Daily Devotion, Daily Bible Reading, and Daily Song can be shown on the Today page.
                    </p>
                  )}
                </div>
              </div>

              {/* Media Upload Box */}
              <div className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
                <h3 className="font-display text-base font-semibold">Upload Media File</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Audio (MP3, WAV, M4A, OGG), Video (MP4, WebM), or Resource (PDF, EPUB, TXT) up to 20 MB — 100% free cloud upload, plays directly in every Android APK.
                </p>

                <label
                  className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-4 py-6 text-center transition-colors ${
                    uploadingMedia
                      ? 'border-emerald-500/60 bg-emerald-500/5 cursor-default'
                      : 'border-slate-300 dark:border-slate-700 hover:border-[var(--accent)] cursor-pointer'
                  }`}
                >
                  {uploadingMedia && uploadProgress !== null ? (
                    <div className="w-full max-w-[260px] space-y-2 py-1">
                      <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 transition-all duration-150 ease-out rounded-full"
                          style={{ width: `${Math.max(1, Math.min(100, uploadProgress))}%` }}
                        />
                      </div>
                      <div className="text-sm font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                        {Math.max(1, Math.min(100, uploadProgress))}%
                      </div>
                    </div>
                  ) : (
                    <>
                      <Upload className="h-6 w-6 text-[var(--accent)] mb-2" />
                      <span className="text-sm font-medium">
                        {draft.mediaUrl
                          ? 'Replace uploaded file'
                          : 'Choose audio, video, or PDF file'}
                      </span>
                      <span className="mt-1.5 text-xs text-slate-500">
                        {draft.fileName
                          ? `${draft.fileName}${draft.fileSizeBytes ? ` (${formatBytes(draft.fileSizeBytes)})` : ''}`
                          : 'Uploads directly to cloud — plays on every Android APK'}
                      </span>
                    </>
                  )}
                  <input
                    type="file"
                    accept="audio/*,video/*,.pdf,.epub,.txt,.mp3,.m4a,.wav,.ogg,.mp4,.m4v,.webm,.mov,.mkv,.3gp,.ogv,.avi"
                    className="hidden"
                    disabled={uploadingMedia}
                    onChange={(e) => {
                      const input = e.currentTarget;
                      const picked = input.files?.[0];
                      void handleMediaFileSelected(picked).finally(() => {
                        input.value = '';
                      });
                    }}
                  />
                </label>

                {!uploadingMedia && uploadError && (
                  <div className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
                    {extractFriendlyErrorMessage(uploadError)}
                  </div>
                )}

                {draft.mediaUrl && (
                  <div className="flex items-center justify-between text-xs bg-[var(--surface-tint)] rounded-xl px-3.5 py-2.5">
                    <span className="truncate font-medium">Attached: {draft.fileName || draft.mediaUrl}</span>
                    <button
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          mediaUrl: '',
                          downloadUrl: '',
                          fileName: '',
                          fileSizeBytes: 0,
                          mimeType: '',
                        }))
                      }
                      className="text-red-600 hover:underline ml-3 shrink-0"
                    >
                      Remove
                    </button>
                  </div>
                )}

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Or Paste Media Link (Internet Archive, Google Drive, Dropbox, GitHub, YouTube, Vimeo, SoundCloud, Spotify, Radio)
                  </label>
                  <input
                    type="url"
                    value={draft.mediaUrl?.startsWith('http') ? draft.mediaUrl : ''}
                    onChange={(e) => {
                      const rawVal = e.target.value.trim();
                      const resolved = resolveMediaLink(rawVal);
                      const finalUrl = resolved.mode === 'direct' ? resolved.url : rawVal;
                      setDraft((prev) => ({
                        ...prev,
                        mediaUrl: finalUrl,
                        downloadUrl: resolved.url || finalUrl,
                        mediaType: resolved.inferredMediaType || prev.mediaType,
                        fileName: finalUrl ? finalUrl.split('/').pop()?.split('?')[0]?.slice(0, 120) || resolved.provider : '',
                      }));
                      // Auto-detect real media type (video vs audio) for Google Drive & extensionless links
                      if (resolved.mode === 'direct' && !resolved.inferredMediaType && finalUrl.startsWith('http')) {
                        const probeUrl = `/api/media-probe?url=${encodeURIComponent(finalUrl)}`;
                        void fetch(probeUrl)
                          .then((r) => (r.ok ? r.json() : null))
                          .then((data: { mediaType?: 'video' | 'audio' | 'document' | null; fileName?: string; mimeType?: string } | null) => {
                            if (!data) return;
                            setDraft((prev) => {
                              if (prev.mediaUrl !== finalUrl) return prev;
                              return {
                                ...prev,
                                mediaType: data.mediaType || prev.mediaType,
                                fileName: data.fileName ? data.fileName.slice(0, 120) : prev.fileName,
                                mimeType: data.mimeType || prev.mimeType,
                              };
                            });
                          })
                          .catch(() => {
                            // Ignore probe failure gracefully
                          });
                      }
                    }}
                    placeholder="https://... (auto-converts Google Drive, Dropbox, GitHub, YouTube, SoundCloud, Spotify, etc.)"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs focus:border-[var(--accent)] focus:outline-none"
                  />
                  {(() => {
                    const info = draft.mediaUrl?.startsWith('http') ? resolveMediaLink(draft.mediaUrl) : null;
                    if (!info?.note) {
                      return (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Google Drive, Dropbox, GitHub, YouTube, Vimeo, SoundCloud, Spotify, Internet Archive, and direct radio links are converted automatically for in-app playback.
                        </p>
                      );
                    }
                    return (
                      <p className={`text-[11px] font-medium ${info.mode === 'mega' ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
                        {info.provider}: {info.note}
                      </p>
                    );
                  })()}
                </div>

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Cover Artwork</span>
                    <label className="text-xs font-medium text-[var(--accent)] hover:underline cursor-pointer">
                      {uploadingCover ? 'Uploading...' : 'Upload custom image'}
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        disabled={uploadingCover}
                        onChange={(e) => void handleCoverFileSelected(e.target.files?.[0])}
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
                    {PRESET_COVERS.map((preset) => (
                      <button
                        key={preset.url}
                        type="button"
                        onClick={() => setDraft((prev) => ({ ...prev, coverImageUrl: preset.url }))}
                        className={`relative rounded-xl overflow-hidden aspect-square border-2 transition-all ${
                          draft.coverImageUrl === preset.url
                            ? 'border-[var(--accent)] scale-95'
                            : 'border-transparent opacity-75 hover:opacity-100'
                        }`}
                        title={preset.label}
                      >
                        <img
                          src={preset.url}
                          alt={preset.label}
                          className={`w-full h-full object-cover ${
                            preset.url === CREATOR_PROFILE.primaryPortrait ? 'object-top' : 'object-center'
                          }`}
                        />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Right Column: Live Text-Audio Alignment Studio */}
            <div className="lg:col-span-7 space-y-5">
              <div className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-semibold">Text–Audio Alignment Studio</h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Import .SRT / .VTT / .LRC, paste lines, or press Spacebar while playing to lock exact timestamps.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-3.5 py-2 text-xs font-medium cursor-pointer transition-colors">
                    <FileText className="h-3.5 w-3.5" />
                    Import SRT/VTT/LRC
                    <input
                      type="file"
                      accept=".srt,.vtt,.lrc,.txt"
                      className="hidden"
                      onChange={(e) => void handleSubtitleFileImport(e.target.files?.[0])}
                    />
                  </label>
                </div>

                {/* Live Audio Preview for Tap-to-Sync */}
                {syncPreviewUrl && (draft.mediaType === 'audio' || draft.mediaType === 'video') && (
                  <div className="rounded-2xl bg-[var(--surface-tint)] p-4 space-y-3">
                    {draft.mediaType === 'video' ? (
                      <div className="flex justify-center rounded-xl bg-black overflow-hidden">
                        <video
                          ref={(el) => {
                            syncAudioRef.current = el;
                          }}
                          src={syncPreviewUrl}
                          controls
                          playsInline
                          onTimeUpdate={(e) => setSyncTime((e.target as HTMLVideoElement).currentTime)}
                          onPlay={() => setSyncPlaying(true)}
                          onPause={() => setSyncPlaying(false)}
                          className="max-h-72 w-auto max-w-full object-contain"
                        />
                      </div>
                    ) : (
                      <audio
                        ref={(el) => {
                          syncAudioRef.current = el;
                        }}
                        src={syncPreviewUrl}
                        controls
                        onTimeUpdate={(e) => setSyncTime((e.target as HTMLAudioElement).currentTime)}
                        onPlay={() => setSyncPlaying(true)}
                        onPause={() => setSyncPlaying(false)}
                        className="w-full"
                      />
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        Current position: {formatTime(syncTime)}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (tapActive) {
                              setTapActive(false);
                            } else {
                              setTapIndex(0);
                              setTapActive(true);
                              void syncAudioRef.current?.play().catch(() => {});
                            }
                          }}
                          disabled={!cues.length}
                          className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-medium transition-colors disabled:opacity-40 ${
                            tapActive
                              ? 'bg-red-600 text-white'
                              : 'bg-[var(--accent)] text-[var(--accent-fg)]'
                          }`}
                        >
                          {tapActive ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                          {tapActive ? 'Stop Tap-Sync' : 'Start Live Tap-Sync'}
                        </button>
                        {tapActive && (
                          <button
                            type="button"
                            onClick={stampCurrentCue}
                            className="inline-flex items-center gap-1.5 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 px-4 py-1.5 text-xs font-semibold"
                          >
                            <Clock className="h-3.5 w-3.5" />
                            Stamp Line {tapIndex + 1} (Space)
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {/* Paste Text Box */}
                <div className="space-y-2">
                  <textarea
                    rows={3}
                    value={rawTextPaste}
                    onChange={(e) => setRawTextPaste(e.target.value)}
                    placeholder={'Paste your text here (one line per synced cue).\nOptional label format: "Opening Prayer | Lord, quiet my heart today."'}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handlePasteToCues}
                      disabled={!rawTextPaste.trim()}
                      className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-3.5 py-2 text-xs font-medium disabled:opacity-40 transition-colors"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Convert Lines to Synced Cues
                    </button>
                    <button
                      type="button"
                      onClick={handleAutoSpace}
                      disabled={!cues.length}
                      className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-3.5 py-2 text-xs font-medium disabled:opacity-40 transition-colors"
                    >
                      <Wand2 className="h-3.5 w-3.5" />
                      Auto-Space to Duration
                    </button>
                    <button
                      type="button"
                      onClick={addBlankCue}
                      className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-3.5 py-2 text-xs font-medium transition-colors"
                    >
                      + Add Single Cue
                    </button>
                  </div>
                </div>

                {/* Cues List Editor */}
                <div className="max-h-[420px] overflow-y-auto space-y-2.5 pr-1">
                  {cues.map((cue, idx) => {
                    const isNextTap = tapActive && idx === tapIndex;
                    return (
                      <div
                        key={cue.id}
                        className={`rounded-2xl border p-3 transition-colors ${
                          isNextTap
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#14171d]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-2 mb-2">
                          <span className="text-xs font-mono tabular-nums text-slate-500 w-6">
                            {idx + 1}.
                          </span>
                          <input
                            type="text"
                            value={cue.label || ''}
                            onChange={(e) => updateCue(idx, { label: e.target.value })}
                            placeholder="Label (optional)"
                            className="w-32 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1a1d24] px-2 py-1 text-xs focus:border-[var(--accent)] focus:outline-none"
                          />
                          <div className="flex items-center gap-1 text-xs font-mono tabular-nums">
                            <span className="text-slate-400">Start</span>
                            <input
                              type="number"
                              step={0.1}
                              min={0}
                              value={cue.startSec}
                              onChange={(e) => updateCue(idx, { startSec: Number(e.target.value) || 0 })}
                              className="w-16 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1a1d24] px-2 py-1 text-xs"
                            />
                            <span className="text-slate-400 ml-1">End</span>
                            <input
                              type="number"
                              step={0.1}
                              min={0}
                              value={cue.endSec}
                              onChange={(e) => updateCue(idx, { endSec: Number(e.target.value) || 0 })}
                              className="w-16 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1a1d24] px-2 py-1 text-xs"
                            />
                          </div>
                          {syncAudioRef.current && (
                            <button
                              type="button"
                              onClick={() => {
                                if (syncAudioRef.current) {
                                  syncAudioRef.current.currentTime = cue.startSec;
                                  void syncAudioRef.current.play().catch(() => {});
                                }
                              }}
                              className="text-xs text-[var(--accent)] hover:underline ml-auto"
                            >
                              Preview
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => removeCue(idx)}
                            className="p-1 text-slate-400 hover:text-red-500 transition-colors"
                            aria-label="Remove cue"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <textarea
                          rows={2}
                          value={cue.text}
                          onChange={(e) => updateCue(idx, { text: e.target.value })}
                          placeholder="Enter sentence, verse, or lyric line..."
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1a1d24] px-3 py-1.5 text-sm focus:border-[var(--accent)] focus:outline-none"
                        />
                      </div>
                    );
                  })}
                  {cues.length === 0 && (
                    <div className="py-8 text-center text-xs text-slate-500">
                      No text cues yet. Paste your transcript above or upload an .SRT / .LRC file.
                    </div>
                  )}
                </div>

                {/* Save Error Banner directly next to Publish button so mobile users always see it */}
                {uploadError && (
                  <div className="rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-4 py-3 text-xs sm:text-sm text-red-700 dark:text-red-300 break-words leading-relaxed">
                    {extractFriendlyErrorMessage(uploadError)}
                  </div>
                )}

                {/* Save Button */}
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => setStudioTab('library')}
                    className="rounded-full px-5 py-2.5 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSave()}
                    disabled={saving || uploadingMedia}
                    className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-6 py-2.5 text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-50 transition-colors"
                  >
                    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                    {saving ? 'Saving...' : editingNew ? 'Publish Session' : 'Save Changes'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Global Template Branding */}
      {studioTab === 'branding' && (
        <div className="max-w-2xl rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-2.5">
            <Palette className="h-5 w-5 text-[var(--accent)]" />
            <h2 className="font-display text-lg font-semibold">Customize Your Template Branding</h2>
          </div>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Update the name, welcome message, announcement banner, and default Google color theme shown to everyone you share this app with.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                App Name
              </label>
              <input
                type="text"
                maxLength={80}
                value={brandDraft.appName}
                onChange={(e) => setBrandDraft((p) => ({ ...p, appName: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
                Church / Ministry Name
              </label>
              <input
                type="text"
                maxLength={100}
                value={brandDraft.organization || ''}
                onChange={(e) => setBrandDraft((p) => ({ ...p, organization: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2.5 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Tagline
            </label>
            <input
              type="text"
              maxLength={180}
              value={brandDraft.tagline || ''}
              onChange={(e) => setBrandDraft((p) => ({ ...p, tagline: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Welcome Message
            </label>
            <textarea
              rows={2}
              maxLength={600}
              value={brandDraft.welcomeMessage || ''}
              onChange={(e) => setBrandDraft((p) => ({ ...p, welcomeMessage: e.target.value }))}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1.5">
              Optional Daily Announcement Banner
            </label>
            <input
              type="text"
              maxLength={300}
              value={brandDraft.announcement || ''}
              onChange={(e) => setBrandDraft((p) => ({ ...p, announcement: e.target.value }))}
              placeholder="Leave empty to hide banner"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2.5 text-sm"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-2">
              Default Color Theme
            </label>
            <div className="flex flex-wrap gap-2">
              {COLOR_THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setBrandDraft((p) => ({ ...p, defaultColorTheme: t.id as ColorTheme }))}
                  className={`inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-medium border transition-colors ${
                    brandDraft.defaultColorTheme === t.id
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <span className="h-3.5 w-3.5 rounded-full" style={{ backgroundColor: t.swatch }} />
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
            <a
              href={`/api/export-android-kit?appName=${encodeURIComponent(brandDraft.appName && brandDraft.appName !== 'Selah' ? brandDraft.appName : 'Righteous Living')}&packageId=com.selah.dailyprayer`}
              className="inline-flex items-center gap-2 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 px-4 py-2.5 text-xs font-medium transition-colors"
            >
              <Download className="h-4 w-4" />
              Download Offline Android APK Kit (.zip)
            </a>
            <button
              onClick={() => void handleSaveBranding()}
              disabled={saving}
              className="rounded-full bg-[var(--accent)] px-6 py-2.5 text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-50 transition-colors"
            >
              {saving ? 'Saving...' : 'Save Branding'}
            </button>
          </div>
        </div>
      )}

      {/* TAB 4: Developer Broadcasts / Updates to All Users */}
      {studioTab === 'updates' && onSaveBroadcast && onDeleteBroadcast && onTogglePinBroadcast && (
        <OwnerBroadcastsTab
          broadcasts={broadcasts}
          broadcastsError={broadcastsError}
          onSaveBroadcast={onSaveBroadcast}
          onDeleteBroadcast={onDeleteBroadcast}
          onTogglePinBroadcast={onTogglePinBroadcast}
          onOpenDirectChat={onOpenDirectChat}
        />
      )}
    </div>
  );
}
