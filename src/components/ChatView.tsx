import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Archive,
  ArrowLeft,
  Ban,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  Copy,
  Edit3,
  Forward,
  Info,
  Loader2,
  LogOut,
  MessageCircle,
  Mic,
  MoreVertical,
  Paperclip,
  Pause,
  Pin,
  PinOff,
  Play,
  Plus,
  RefreshCw,
  Reply,
  Search,
  Send,
  Settings,
  Square,
  Star,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  db,
  extractFriendlyErrorMessage,
  resendVerificationEmail,
} from '../lib/firebase';
import { formatTime } from '../types';
import {
  blobToDataUrl,
  buildDirectChatId,
  formatBubbleTime,
  formatChatTimestamp,
  formatDateDivider,
  getBubbleClasses,
  getInitials,
  getTimestampMs,
  getWallpaperClasses,
  hashEmailForDirectory,
  isLightMineBubble,
  loadChatSettings,
  MAX_VOICE_DATA_CHARS,
  MAX_VOICE_SECONDS,
  pickSupportedAudioMime,
  QUICK_REACTIONS,
  saveChatSettings,
  type ChatBubbleTone,
  type ChatFontSize,
  type ChatMessage,
  type ChatProfile,
  type ChatRoom,
  type ChatWallpaper,
  type LocalChatSettings,
} from '../lib/chatUtils';
import {
  ChatMediaAttachment,
  classifyUrl,
  extractMediaLinksFromText,
  RichMessageText,
  stripRenderedUrlsFromText,
} from '../lib/chatMedia';
import { ChatFloatingViewer, type ChatFloatingMediaItem } from './ChatFloatingViewer';
import { AuthPanel } from './AuthPanel';
import type { BibleRefTarget } from '../lib/bibleRefParser';

interface ChatViewProps {
  authReady?: boolean;
  user: User | null;
  emailVerified: boolean;
  onGoogleSignIn: () => Promise<void> | void;
  onRefreshUser: () => Promise<void>;
  onNotice: (msg: string) => void;
  onOpenBibleRef?: (target: BibleRefTarget) => void;
  initialDirectTarget?: { uid: string; displayName: string; token: number } | null;
  onClearInitialDirectTarget?: () => void;
  backendBaseUrl?: string;
}

type RoomFilter = 'all' | 'unread' | 'direct' | 'group' | 'archived';

function VoiceNoteBubble({
  src,
  durationSec,
  lightBubble,
}: {
  src: string;
  durationSec?: number;
  lightBubble: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [total, setTotal] = useState(durationSec || 0);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    const onTime = () => setCurrent(el.currentTime);
    const onMeta = () => {
      if (Number.isFinite(el.duration) && el.duration > 0) setTotal(el.duration);
    };
    const onEnded = () => {
      setPlaying(false);
      setCurrent(0);
    };
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('loadedmetadata', onMeta);
    el.addEventListener('ended', onEnded);
    return () => {
      el.removeEventListener('timeupdate', onTime);
      el.removeEventListener('loadedmetadata', onMeta);
      el.removeEventListener('ended', onEnded);
    };
  }, []);

  const toggle = () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
      setPlaying(false);
    } else {
      void el.play().then(() => setPlaying(true)).catch(() => setPlaying(false));
    }
  };

  const progress = total > 0 ? Math.min(100, (current / total) * 100) : 0;

  return (
    <div className="flex items-center gap-2.5 min-w-[205px] sm:min-w-[235px] py-0.5">
      <audio ref={audioRef} src={src} preload="metadata" />
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          toggle();
        }}
        className={`flex h-9 w-9 items-center justify-center rounded-full shrink-0 transition-transform active:scale-95 ${
          lightBubble
            ? 'bg-emerald-600 text-white hover:bg-emerald-700'
            : 'bg-white/20 hover:bg-white/30 text-white'
        }`}
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
      >
        {playing ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current ml-0.5" />}
      </button>
      <div className="flex-1 min-w-0 space-y-1">
        <div
          className={`h-1.5 w-full rounded-full overflow-hidden ${
            lightBubble ? 'bg-black/15 dark:bg-white/20' : 'bg-white/25'
          }`}
        >
          <div
            className={`h-full rounded-full transition-[width] duration-100 ${
              lightBubble ? 'bg-emerald-600 dark:bg-emerald-400' : 'bg-white'
            }`}
            style={{ width: `${progress}%` }}
          />
        </div>
        <div className={`flex items-center justify-between text-[10px] tabular-nums ${lightBubble ? 'opacity-70' : 'text-white/80'}`}>
          <span>Voice note</span>
          <span>{formatTime(playing ? current : total)}</span>
        </div>
      </div>
    </div>
  );
}

export function ChatView({
  authReady = true,
  user,
  emailVerified,
  onGoogleSignIn,
  onRefreshUser,
  onNotice,
  onOpenBibleRef,
  initialDirectTarget,
  onClearInitialDirectTarget,
  backendBaseUrl,
}: ChatViewProps) {
  const [rooms, setRooms] = useState<ChatRoom[]>([]);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [profileCache, setProfileCache] = useState<Record<string, ChatProfile>>({});
  const [directoryUsers, setDirectoryUsers] = useState<ChatProfile[]>([]);
  const [loadingDirectory, setLoadingDirectory] = useState(false);
  const [directoryError, setDirectoryError] = useState('');
  const [floatingMedia, setFloatingMedia] = useState<ChatFloatingMediaItem | null>(null);
  const [myProfile, setMyProfile] = useState<ChatProfile | null>(null);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [chatError, setChatError] = useState('');
  const [micHelpMsg, setMicHelpMsg] = useState('');
  const [verifyBusy, setVerifyBusy] = useState(false);

  const [roomSearch, setRoomSearch] = useState('');
  const [roomFilter, setRoomFilter] = useState<RoomFilter>('all');
  const [messageSearchOpen, setMessageSearchOpen] = useState(false);
  const [messageSearch, setMessageSearch] = useState('');

  const [draftText, setDraftText] = useState('');
  const [sending, setSending] = useState(false);
  const [replyTarget, setReplyTarget] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [actionMsgId, setActionMsgId] = useState<string | null>(null);
  const [forwardMsg, setForwardMsg] = useState<ChatMessage | null>(null);

  // Panels: new direct, new group, settings, room info, media link composer, forward
  const [modal, setModal] = useState<'none' | 'new_direct' | 'new_group' | 'settings' | 'info' | 'attach_link' | 'forward' | 'starred'>('none');
  const [menuOpen, setMenuOpen] = useState(false);

  // Directory search & fallback email lookup
  const [userPickerSearch, setUserPickerSearch] = useState('');
  const [directEmail, setDirectEmail] = useState('');
  const [showEmailFallback, setShowEmailFallback] = useState(false);
  const [modalBusy, setModalBusy] = useState(false);
  const [modalError, setModalError] = useState('');

  // New group chat form
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [groupSelectedUids, setGroupSelectedUids] = useState<string[]>([]);

  // Attach zero-cost HTTPS media link form
  const [attachUrl, setAttachUrl] = useState('');
  const [attachCaption, setAttachCaption] = useState('');

  // Room info edits
  const [editRoomName, setEditRoomName] = useState('');
  const [editRoomDesc, setEditRoomDesc] = useState('');

  // Settings edits
  const [chatPrefs, setChatPrefs] = useState<LocalChatSettings>(loadChatSettings);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editStatusText, setEditStatusText] = useState('');
  const [editBio, setEditBio] = useState('');

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordCancelledRef = useRef(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const handledTargetTokenRef = useRef<number | null>(null);

  const selectedRoom = useMemo(
    () => rooms.find((r) => r.id === selectedRoomId) || null,
    [rooms, selectedRoomId],
  );

  const isVerified = Boolean(user && (emailVerified || user.emailVerified));

  const updateChatPrefs = useCallback((patch: Partial<LocalChatSettings>) => {
    setChatPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveChatSettings(next);
      return next;
    });
  }, []);

  const myDisplayName = (myProfile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'Friend').slice(0, 60);

  // Restore saved draft whenever switching rooms
  useEffect(() => {
    if (!selectedRoomId) {
      setDraftText('');
      return;
    }
    setDraftText(chatPrefs.draftsByRoom[selectedRoomId] || '');
    setReplyTarget(null);
    setEditingMsg(null);
    setActionMsgId(null);
    setMessageSearchOpen(false);
    setMessageSearch('');
    setMicHelpMsg('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRoomId]);

  const handleDraftChange = (val: string) => {
    setDraftText(val);
    if (selectedRoomId && !editingMsg) {
      const nextDrafts = { ...chatPrefs.draftsByRoom };
      if (val.trim()) nextDrafts[selectedRoomId] = val;
      else delete nextDrafts[selectedRoomId];
      updateChatPrefs({ draftsByRoom: nextDrafts });
    }
  };

  // Load current user's profile & register in chatDirectory
  useEffect(() => {
    if (!user) return;
    let active = true;
    const syncProfile = async () => {
      try {
        const snap = await getDoc(doc(db, 'chatProfiles', user.uid));
        if (snap.exists() && active) {
          const data = { ...(snap.data() as ChatProfile), uid: user.uid };
          setMyProfile(data);
          setEditDisplayName(data.displayName || '');
          setEditStatusText(data.statusText || '');
          setEditBio(data.bio || '');
          setProfileCache((prev) => ({ ...prev, [user.uid]: data }));
          return;
        }
        const fallbackName = (user.displayName || user.email?.split('@')[0] || 'Friend').slice(0, 60);
        const seedProfile: ChatProfile = {
          uid: user.uid,
          displayName: fallbackName,
          statusText: 'Walking with Jesus · Aluta Continua',
          bio: '',
        };
        if (active) {
          setMyProfile(seedProfile);
          setEditDisplayName(seedProfile.displayName);
          setEditStatusText(seedProfile.statusText || '');
          setEditBio('');
        }
        if (isVerified) {
          await setDoc(doc(db, 'chatProfiles', user.uid), {
            uid: user.uid,
            displayName: fallbackName,
            statusText: seedProfile.statusText,
            bio: '',
            updatedAt: serverTimestamp(),
          });
          if (user.email) {
            const emailHash = await hashEmailForDirectory(user.email);
            await setDoc(doc(db, 'chatDirectory', emailHash), {
              uid: user.uid,
              displayName: fallbackName,
              updatedAt: serverTimestamp(),
            });
          }
        }
      } catch (err) {
        console.warn('Chat profile sync note:', err);
      }
    };
    void syncProfile();
    return () => {
      active = false;
    };
  }, [user, isVerified]);

  // Load non-PII App Users directory so users can tap any member without typing emails
  const fetchDirectoryUsers = useCallback(async () => {
    if (!user) return;
    setLoadingDirectory(true);
    setDirectoryError('');
    try {
      const snap = await getDocs(query(collection(db, 'chatProfiles'), limit(120)));
      const list: ChatProfile[] = [];
      const cachePatch: Record<string, ChatProfile> = {};
      snap.docs.forEach((d) => {
        const prof = { ...(d.data() as ChatProfile), uid: d.id };
        list.push(prof);
        cachePatch[d.id] = prof;
      });
      list.sort((a, b) => (a.displayName || '').localeCompare(b.displayName || '', undefined, { sensitivity: 'base' }));
      setDirectoryUsers(list);
      setProfileCache((prev) => ({ ...prev, ...cachePatch }));
    } catch (err) {
      console.warn('Directory fetch note:', err);
      setDirectoryError(extractFriendlyErrorMessage(err, 'Could not load app members right now.'));
    } finally {
      setLoadingDirectory(false);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      void fetchDirectoryUsers();
    }
  }, [user, fetchDirectoryUsers]);

  // Subscribe to rooms where current user is a member (bounded to 50 rooms)
  useEffect(() => {
    if (!user) {
      setRooms([]);
      setLoadingRooms(false);
      return;
    }
    setLoadingRooms(true);
    setChatError('');
    const q = query(
      collection(db, 'chats'),
      where('memberIds', 'array-contains', user.uid),
      limit(50),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as ChatRoom), id: d.id }))
          .sort((a, b) => getTimestampMs(b.lastMessageAt) - getTimestampMs(a.lastMessageAt));
        setRooms(list);
        setLoadingRooms(false);
      },
      (err) => {
        console.warn('Chat rooms listener error:', err);
        setChatError('Could not load conversations right now.');
        setLoadingRooms(false);
      },
    );
    return unsub;
  }, [user]);

  // Lazy-fetch missing member display profiles
  useEffect(() => {
    if (!user || rooms.length === 0) return;
    const needed = new Set<string>();
    rooms.forEach((r) => {
      r.memberIds.slice(0, 12).forEach((uid) => {
        if (!profileCache[uid]) needed.add(uid);
      });
    });
    if (needed.size === 0) return;
    let active = true;
    const loadMissing = async () => {
      const additions: Record<string, ChatProfile> = {};
      await Promise.all(
        Array.from(needed).slice(0, 15).map(async (uid) => {
          try {
            const s = await getDoc(doc(db, 'chatProfiles', uid));
            if (s.exists()) additions[uid] = { ...(s.data() as ChatProfile), uid: s.id };
          } catch {
            // Skip quietly
          }
        }),
      );
      if (active && Object.keys(additions).length > 0) {
        setProfileCache((prev) => ({ ...prev, ...additions }));
      }
    };
    void loadMissing();
    return () => {
      active = false;
    };
  }, [rooms, user, profileCache]);

  // Subscribe to messages for selected room (bounded to latest 80)
  useEffect(() => {
    if (!user || !selectedRoomId) {
      setMessages([]);
      return;
    }
    const q = query(
      collection(db, 'chats', selectedRoomId, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(80),
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ ...(d.data() as ChatMessage), id: d.id }))
          .reverse();
        setMessages(list);
      },
      (err) => {
        console.warn('Messages listener error:', err);
        setChatError('Could not load messages for this chat.');
      },
    );
    return unsub;
  }, [user, selectedRoomId]);

  // Mark room seen locally & send read receipt for latest incoming message (quota-safe: only latest 5 unread)
  useEffect(() => {
    if (!user || !selectedRoomId || messages.length === 0) return;
    const lastMs = Math.max(Date.now(), getTimestampMs(messages[messages.length - 1]?.createdAt));
    if ((chatPrefs.lastSeenByRoom[selectedRoomId] || 0) < lastMs - 1000) {
      updateChatPrefs({
        lastSeenByRoom: { ...chatPrefs.lastSeenByRoom, [selectedRoomId]: lastMs },
      });
    }
    if (!isVerified || !chatPrefs.sendReadReceipts) return;
    const unreadIncoming = messages
      .slice(-5)
      .filter((m) => m.senderId !== user.uid && !(m.readBy || []).includes(user.uid));
    if (unreadIncoming.length === 0) return;
    unreadIncoming.forEach((m) => {
      const nextRead = Array.from(new Set([...(m.readBy || []), user.uid])).slice(0, 50);
      void updateDoc(doc(db, 'chats', selectedRoomId, 'messages', m.id), {
        readBy: nextRead,
      }).catch(() => undefined);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, selectedRoomId, user, isVerified, chatPrefs.sendReadReceipts]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selectedRoomId]);

  // Clean up microphone on unmount
  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      recordStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const ensureVerifiedBeforeWrite = useCallback((): boolean => {
    if (!user) return false;
    if (!isVerified) {
      setChatError('Please verify your email address once before sending messages or starting chats.');
      return false;
    }
    return true;
  }, [user, isVerified]);

  // Start or open a 1-on-1 direct chat directly from a user UID + displayName (NO email required!)
  const startDirectChatWithProfile = useCallback(
    async (targetUid: string, targetName: string) => {
      if (!user || !ensureVerifiedBeforeWrite()) return;
      if (targetUid === user.uid) {
        setModalError('That is your own account. Pick another member to chat with.');
        return;
      }
      setModalBusy(true);
      setModalError('');
      setChatError('');
      try {
        const roomId = buildDirectChatId(user.uid, targetUid);
        const roomRef = doc(db, 'chats', roomId);
        let roomExists = false;
        try {
          const existingSnap = await getDoc(roomRef);
          roomExists = existingSnap.exists();
        } catch {
          // If an older rule version rejects get on a non-existent doc, proceed safely to create check via rooms list
          roomExists = rooms.some((r) => r.id === roomId);
        }
        if (!roomExists) {
          await setDoc(roomRef, {
            id: roomId,
            type: 'direct',
            name: `${myDisplayName} & ${targetName}`.slice(0, 80),
            description: '',
            memberIds: [user.uid, targetUid],
            adminIds: [user.uid, targetUid],
            createdBy: user.uid,
            lastMessageText: 'Started a fellowship conversation',
            lastMessageBy: user.uid,
            lastMessageAt: serverTimestamp(),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        setProfileCache((prev) => ({
          ...prev,
          [targetUid]: prev[targetUid] || { uid: targetUid, displayName: targetName },
        }));
        setSelectedRoomId(roomId);
        setDirectEmail('');
        setUserPickerSearch('');
        setModal('none');
        onNotice(`Opened chat with ${targetName}.`);
      } catch (err) {
        setModalError(extractFriendlyErrorMessage(err, 'Could not start that chat. Please try again.'));
        setChatError(extractFriendlyErrorMessage(err, 'Could not start that chat. Please try again.'));
      } finally {
        setModalBusy(false);
      }
    },
    [user, ensureVerifiedBeforeWrite, myDisplayName, onNotice, rooms],
  );

  // Jump straight into a direct chat if opened from Studio's App Users list
  useEffect(() => {
    if (!user || !initialDirectTarget || !isVerified) return;
    if (handledTargetTokenRef.current === initialDirectTarget.token) return;
    handledTargetTokenRef.current = initialDirectTarget.token;
    void startDirectChatWithProfile(initialDirectTarget.uid, initialDirectTarget.displayName).finally(() => {
      onClearInitialDirectTarget?.();
    });
  }, [user, isVerified, initialDirectTarget, startDirectChatWithProfile, onClearInitialDirectTarget]);

  const getRoomDisplayTitle = useCallback(
    (room: ChatRoom): string => {
      if (room.type === 'group') return room.name;
      const otherUid = room.memberIds.find((id) => id !== user?.uid);
      if (otherUid && profileCache[otherUid]?.displayName) {
        return profileCache[otherUid].displayName;
      }
      return room.name;
    },
    [profileCache, user?.uid],
  );

  const getRoomSubtitle = useCallback(
    (room: ChatRoom): string => {
      if (room.type === 'group') {
        return `${room.memberIds.length} ${room.memberIds.length === 1 ? 'member' : 'members'}`;
      }
      const otherUid = room.memberIds.find((id) => id !== user?.uid);
      return (otherUid && profileCache[otherUid]?.statusText) || 'Tap for contact info';
    },
    [profileCache, user?.uid],
  );

  const isRoomUnread = useCallback(
    (room: ChatRoom): boolean => {
      if (!user || room.lastMessageBy === user.uid) return false;
      const lastMs = getTimestampMs(room.lastMessageAt);
      const seenMs = chatPrefs.lastSeenByRoom[room.id] || 0;
      return lastMs > seenMs && room.id !== selectedRoomId;
    },
    [user, chatPrefs.lastSeenByRoom, selectedRoomId],
  );

  const filteredRooms = useMemo(() => {
    const term = roomSearch.trim().toLowerCase();
    return rooms.filter((r) => {
      const archived = chatPrefs.archivedChatIds.includes(r.id);
      if (roomFilter === 'archived' && !archived) return false;
      if (roomFilter !== 'archived' && archived) return false;
      if (roomFilter === 'direct' && r.type !== 'direct') return false;
      if (roomFilter === 'group' && r.type !== 'group') return false;
      if (roomFilter === 'unread' && !isRoomUnread(r)) return false;

      if (r.type === 'direct') {
        const otherUid = r.memberIds.find((id) => id !== user?.uid);
        if (otherUid && chatPrefs.blockedUids.includes(otherUid)) return false;
      }

      if (!term) return true;
      const title = getRoomDisplayTitle(r).toLowerCase();
      return title.includes(term) || (r.lastMessageText || '').toLowerCase().includes(term);
    });
  }, [rooms, roomSearch, roomFilter, chatPrefs.archivedChatIds, chatPrefs.blockedUids, isRoomUnread, getRoomDisplayTitle, user?.uid]);

  const pickerUsers = useMemo(() => {
    const term = userPickerSearch.trim().toLowerCase();
    return directoryUsers.filter((u) => {
      if (u.uid === user?.uid) return false;
      if (chatPrefs.blockedUids.includes(u.uid)) return false;
      if (!term) return true;
      return (
        (u.displayName || '').toLowerCase().includes(term) ||
        (u.statusText || '').toLowerCase().includes(term)
      );
    });
  }, [directoryUsers, user?.uid, chatPrefs.blockedUids, userPickerSearch]);

  const pinnedMessages = useMemo(() => messages.filter((m) => Boolean(m.pinned)), [messages]);
  const visibleMessages = useMemo(() => {
    const term = messageSearch.trim().toLowerCase();
    if (!term) return messages;
    return messages.filter(
      (m) => (m.text || '').toLowerCase().includes(term) || (m.senderName || '').toLowerCase().includes(term),
    );
  }, [messages, messageSearch]);

  const handleSaveProfileSettings = async () => {
    if (!user || !ensureVerifiedBeforeWrite()) return;
    const cleanName = editDisplayName.trim().slice(0, 60);
    if (!cleanName) {
      setModalError('Display name cannot be empty.');
      return;
    }
    setModalBusy(true);
    setModalError('');
    try {
      const statusText = editStatusText.trim().slice(0, 120);
      const bio = editBio.trim().slice(0, 240);
      await setDoc(doc(db, 'chatProfiles', user.uid), {
        uid: user.uid,
        displayName: cleanName,
        statusText,
        bio,
        updatedAt: serverTimestamp(),
      });
      if (user.email) {
        const emailHash = await hashEmailForDirectory(user.email);
        await setDoc(doc(db, 'chatDirectory', emailHash), {
          uid: user.uid,
          displayName: cleanName,
          updatedAt: serverTimestamp(),
        });
      }
      const nextProfile: ChatProfile = { uid: user.uid, displayName: cleanName, statusText, bio };
      setMyProfile(nextProfile);
      setProfileCache((prev) => ({ ...prev, [user.uid]: nextProfile }));
      setDirectoryUsers((prev) =>
        prev.map((u) => (u.uid === user.uid ? nextProfile : u)),
      );
      onNotice('Chat profile & settings saved.');
      setModal('none');
    } catch (err) {
      setModalError(extractFriendlyErrorMessage(err, 'Could not save profile right now.'));
    } finally {
      setModalBusy(false);
    }
  };

  const handleLookupByEmailFallback = async () => {
    if (!user || !ensureVerifiedBeforeWrite()) return;
    const email = directEmail.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      setModalError('Enter a valid email address.');
      return;
    }
    if (user.email && email === user.email.trim().toLowerCase()) {
      setModalError('That is your own email.');
      return;
    }
    setModalBusy(true);
    setModalError('');
    try {
      const hash = await hashEmailForDirectory(email);
      const dirSnap = await getDoc(doc(db, 'chatDirectory', hash));
      if (!dirSnap.exists()) {
        setModalError('No verified member found with that email yet. Ask them to sign in and verify their email once.');
        setModalBusy(false);
        return;
      }
      const target = dirSnap.data() as { uid: string; displayName: string };
      await startDirectChatWithProfile(target.uid, target.displayName);
    } catch (err) {
      setModalError(extractFriendlyErrorMessage(err, 'Could not find that member.'));
    } finally {
      setModalBusy(false);
    }
  };

  const handleCreateGroupChat = async () => {
    if (!user || !ensureVerifiedBeforeWrite()) return;
    const name = groupName.trim().slice(0, 80);
    if (!name) {
      setModalError('Please enter a group name.');
      return;
    }
    setModalBusy(true);
    setModalError('');
    try {
      const memberIds = Array.from(new Set([user.uid, ...groupSelectedUids])).slice(0, 50);
      const roomId = `grp_${Date.now()}`;
      await setDoc(doc(db, 'chats', roomId), {
        id: roomId,
        type: 'group',
        name,
        description: groupDesc.trim().slice(0, 240),
        memberIds,
        adminIds: [user.uid],
        createdBy: user.uid,
        lastMessageText: `${myDisplayName} created the group`,
        lastMessageBy: user.uid,
        lastMessageAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setSelectedRoomId(roomId);
      setGroupName('');
      setGroupDesc('');
      setGroupSelectedUids([]);
      setUserPickerSearch('');
      setModal('none');
      onNotice(`Created group "${name}".`);
    } catch (err) {
      setModalError(extractFriendlyErrorMessage(err, 'Could not create the group right now.'));
    } finally {
      setModalBusy(false);
    }
  };

  const sendMessageRecord = async (payload: {
    type: 'text' | 'voice';
    text: string;
    targetRoomId?: string;
    voiceData?: string;
    voiceMime?: string;
    voiceDurationSec?: number;
    forwardedFrom?: string;
  }) => {
    const destRoomId = payload.targetRoomId || selectedRoom?.id;
    if (!user || !destRoomId || !ensureVerifiedBeforeWrite()) return;
    setSending(true);
    setChatError('');
    try {
      const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const batch = writeBatch(db);
      const msgRef = doc(db, 'chats', destRoomId, 'messages', msgId);
      const roomRef = doc(db, 'chats', destRoomId);

      const messageDoc: Record<string, unknown> = {
        id: msgId,
        chatId: destRoomId,
        senderId: user.uid,
        senderName: myDisplayName,
        type: payload.type,
        text: payload.text.slice(0, 2000),
        readBy: [user.uid],
        createdAt: serverTimestamp(),
      };
      if (payload.voiceData) messageDoc.voiceData = payload.voiceData;
      if (payload.voiceMime) messageDoc.voiceMime = payload.voiceMime.slice(0, 80);
      if (typeof payload.voiceDurationSec === 'number') {
        messageDoc.voiceDurationSec = Math.max(0, Math.min(120, Math.round(payload.voiceDurationSec)));
      }
      if (payload.forwardedFrom) {
        messageDoc.forwardedFrom = payload.forwardedFrom.slice(0, 60);
      }
      if (replyTarget && !payload.targetRoomId) {
        messageDoc.replyToId = replyTarget.id;
        messageDoc.replyToSender = replyTarget.senderName.slice(0, 60);
        messageDoc.replyToText = (replyTarget.type === 'voice' ? 'Voice note' : replyTarget.text).slice(0, 160);
      }

      const previewText =
        payload.type === 'voice'
          ? `Voice note (${formatTime(payload.voiceDurationSec || 0)})`
          : payload.text.slice(0, 180);

      batch.set(msgRef, messageDoc);
      batch.update(roomRef, {
        lastMessageText: previewText,
        lastMessageBy: user.uid,
        lastMessageAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      if (!payload.targetRoomId) {
        setDraftText('');
        setReplyTarget(null);
        const nextDrafts = { ...chatPrefs.draftsByRoom };
        delete nextDrafts[destRoomId];
        updateChatPrefs({ draftsByRoom: nextDrafts });
      }
    } catch (err) {
      setChatError(extractFriendlyErrorMessage(err, 'Message could not be sent. Verify your email and check your connection.'));
    } finally {
      setSending(false);
    }
  };

  const handleSendText = async () => {
    const clean = draftText.trim();
    if (!clean || sending) return;
    if (editingMsg && selectedRoom && user) {
      setSending(true);
      try {
        await updateDoc(doc(db, 'chats', selectedRoom.id, 'messages', editingMsg.id), {
          text: clean.slice(0, 2000),
          editedAt: serverTimestamp(),
        });
        setEditingMsg(null);
        setDraftText('');
        onNotice('Message edited.');
      } catch (err) {
        setChatError(extractFriendlyErrorMessage(err, 'Could not edit that message.'));
      } finally {
        setSending(false);
      }
      return;
    }
    await sendMessageRecord({ type: 'text', text: clean });
  };

  const handleSendAttachedLink = async () => {
    const raw = attachUrl.trim();
    if (!raw) {
      setModalError('Paste an https:// link to a video, audio file, photo, PDF, or webpage.');
      return;
    }
    const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const caption = attachCaption.trim();
    const combined = caption ? `${caption}\n${normalized}` : normalized;
    setModalBusy(true);
    setModalError('');
    try {
      await sendMessageRecord({ type: 'text', text: combined });
      setAttachUrl('');
      setAttachCaption('');
      setModal('none');
      onNotice('Shared media link in chat!');
    } finally {
      setModalBusy(false);
    }
  };

  const handleToggleReaction = async (msg: ChatMessage, emoji: string) => {
    if (!selectedRoom || !user || !ensureVerifiedBeforeWrite()) return;
    const prevMap = msg.reactions || {};
    const currentList = Array.isArray(prevMap[emoji]) ? [...prevMap[emoji]] : [];
    const nextMap: Record<string, string[]> = { ...prevMap };
    if (currentList.includes(user.uid)) {
      const filtered = currentList.filter((id) => id !== user.uid);
      if (filtered.length > 0) nextMap[emoji] = filtered;
      else delete nextMap[emoji];
    } else {
      nextMap[emoji] = [...currentList, user.uid].slice(0, 50);
    }
    setActionMsgId(null);
    try {
      await updateDoc(doc(db, 'chats', selectedRoom.id, 'messages', msg.id), {
        reactions: nextMap,
      });
    } catch (err) {
      setChatError(extractFriendlyErrorMessage(err, 'Could not save reaction.'));
    }
  };

  const handleTogglePinMessage = async (msg: ChatMessage) => {
    if (!selectedRoom || !user || !ensureVerifiedBeforeWrite()) return;
    setActionMsgId(null);
    try {
      await updateDoc(doc(db, 'chats', selectedRoom.id, 'messages', msg.id), {
        pinned: !msg.pinned,
      });
      onNotice(!msg.pinned ? 'Message pinned.' : 'Message unpinned.');
    } catch (err) {
      setChatError(extractFriendlyErrorMessage(err, 'Could not pin message.'));
    }
  };

  const handleToggleStarMessage = (msgId: string) => {
    const exists = chatPrefs.starredMessageIds.includes(msgId);
    updateChatPrefs({
      starredMessageIds: exists
        ? chatPrefs.starredMessageIds.filter((id) => id !== msgId)
        : [...chatPrefs.starredMessageIds, msgId].slice(-200),
    });
    setActionMsgId(null);
    onNotice(exists ? 'Removed from starred.' : 'Message starred.');
  };

  const handleCopyMessage = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotice('Message copied.');
    } catch {
      onNotice('Could not copy message on this device.');
    }
    setActionMsgId(null);
  };

  const handleForwardToRoom = async (targetRoom: ChatRoom) => {
    if (!forwardMsg) return;
    setModalBusy(true);
    try {
      await sendMessageRecord({
        type: forwardMsg.type,
        text: forwardMsg.text,
        targetRoomId: targetRoom.id,
        voiceData: forwardMsg.voiceData,
        voiceMime: forwardMsg.voiceMime,
        voiceDurationSec: forwardMsg.voiceDurationSec,
        forwardedFrom: forwardMsg.senderName,
      });
      setForwardMsg(null);
      setModal('none');
      setSelectedRoomId(targetRoom.id);
      onNotice(`Forwarded to ${getRoomDisplayTitle(targetRoom)}.`);
    } finally {
      setModalBusy(false);
    }
  };

  const handleStartVoiceRecording = async () => {
    if (!user || !selectedRoom || !ensureVerifiedBeforeWrite()) return;
    setChatError('');
    setMicHelpMsg('');
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setMicHelpMsg('Voice recording is not supported inside this device WebView/browser. Try opening Righteous Living in Chrome to record voice notes.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickSupportedAudioMime();
      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType, audioBitsPerSecond: 24000 } : { audioBitsPerSecond: 24000 },
      );
      recordStreamRef.current = stream;
      recorderRef.current = recorder;
      recordChunksRef.current = [];
      recordCancelledRef.current = false;
      const startedAt = Date.now();

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
        recordTimerRef.current = null;
        stream.getTracks().forEach((t) => t.stop());
        recordStreamRef.current = null;
        setRecording(false);
        const durationSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
        setRecordSec(0);
        if (recordCancelledRef.current) return;
        const blob = new Blob(recordChunksRef.current, { type: mimeType || 'audio/webm' });
        if (blob.size === 0) return;
        void blobToDataUrl(blob)
          .then((dataUrl) => {
            if (dataUrl.length > MAX_VOICE_DATA_CHARS) {
              setChatError('Voice note was too long for free cloud storage. Please keep it under 40 seconds.');
              return;
            }
            return sendMessageRecord({
              type: 'voice',
              text: `Voice note (${formatTime(durationSec)})`,
              voiceData: dataUrl,
              voiceMime: blob.type || 'audio/webm',
              voiceDurationSec: durationSec,
            });
          })
          .catch(() => setChatError('Could not process voice note.'));
      };

      recorder.start(250);
      setRecording(true);
      setRecordSec(0);
      recordTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAt) / 1000);
        setRecordSec(elapsed);
        if (elapsed >= MAX_VOICE_SECONDS && recorder.state === 'recording') {
          recorder.stop();
        }
      }, 500);
    } catch (err) {
      const name = (err as { name?: string })?.name || '';
      if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setMicHelpMsg('No microphone detected on this device.');
      } else if (name === 'NotReadableError') {
        setMicHelpMsg('Your microphone is currently in use by another app. Close it and tap Try Again.');
      } else {
        setMicHelpMsg(
          'Microphone permission is blocked. On Android: open Phone Settings → Apps → Righteous Living (or Chrome) → Permissions → Microphone → Allow. If installed as an APK wrapper, the APK build must include RECORD_AUDIO and WebView permission handling.',
        );
      }
    }
  };

  const stopVoiceRecording = (cancel: boolean) => {
    recordCancelledRef.current = cancel;
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.stop();
    }
  };

  const handleDeleteMessage = async (msg: ChatMessage) => {
    if (!selectedRoom || !user) return;
    setActionMsgId(null);
    try {
      await deleteDoc(doc(db, 'chats', selectedRoom.id, 'messages', msg.id));
    } catch {
      setChatError('Could not delete message.');
    }
  };

  const handleToggleMute = (roomId: string) => {
    const exists = chatPrefs.mutedChatIds.includes(roomId);
    updateChatPrefs({
      mutedChatIds: exists
        ? chatPrefs.mutedChatIds.filter((id) => id !== roomId)
        : [...chatPrefs.mutedChatIds, roomId],
    });
    onNotice(exists ? 'Notifications unmuted.' : 'Chat muted.');
  };

  const handleToggleArchive = (roomId: string) => {
    const exists = chatPrefs.archivedChatIds.includes(roomId);
    updateChatPrefs({
      archivedChatIds: exists
        ? chatPrefs.archivedChatIds.filter((id) => id !== roomId)
        : [...chatPrefs.archivedChatIds, roomId],
    });
    if (!exists && selectedRoomId === roomId) setSelectedRoomId(null);
    onNotice(exists ? 'Chat restored.' : 'Chat archived.');
  };

  const handleToggleBlockUser = (uid: string, name: string) => {
    const exists = chatPrefs.blockedUids.includes(uid);
    updateChatPrefs({
      blockedUids: exists
        ? chatPrefs.blockedUids.filter((id) => id !== uid)
        : [...chatPrefs.blockedUids, uid],
    });
    if (!exists) {
      setSelectedRoomId(null);
      setModal('none');
    }
    onNotice(exists ? `Unblocked ${name}.` : `Hidden & blocked ${name} on this device.`);
  };

  const handleSaveGroupInfo = async () => {
    if (!user || !selectedRoom || !selectedRoom.adminIds.includes(user.uid)) return;
    const cleanName = editRoomName.trim().slice(0, 80);
    if (!cleanName) {
      setModalError('Group name cannot be empty.');
      return;
    }
    setModalBusy(true);
    setModalError('');
    try {
      await updateDoc(doc(db, 'chats', selectedRoom.id), {
        name: cleanName,
        description: editRoomDesc.trim().slice(0, 240),
        updatedAt: serverTimestamp(),
      });
      onNotice('Group details saved.');
    } catch {
      setModalError('Could not update group details.');
    } finally {
      setModalBusy(false);
    }
  };

  const handleAddMemberByUid = async (uid: string, displayName: string) => {
    if (!user || !selectedRoom || !selectedRoom.adminIds.includes(user.uid)) return;
    if (selectedRoom.memberIds.includes(uid)) return;
    if (selectedRoom.memberIds.length >= 50) {
      setModalError('Groups support up to 50 members on the free tier.');
      return;
    }
    setModalBusy(true);
    setModalError('');
    try {
      await updateDoc(doc(db, 'chats', selectedRoom.id), {
        memberIds: [...selectedRoom.memberIds, uid],
        updatedAt: serverTimestamp(),
      });
      onNotice(`Added ${displayName} to the group.`);
    } catch (err) {
      setModalError(extractFriendlyErrorMessage(err, 'Could not add that member.'));
    } finally {
      setModalBusy(false);
    }
  };

  const handleRemoveMember = async (uidToRemove: string) => {
    if (!user || !selectedRoom || !selectedRoom.adminIds.includes(user.uid)) return;
    if (selectedRoom.memberIds.length <= 1) return;
    const nextMembers = selectedRoom.memberIds.filter((id) => id !== uidToRemove);
    const nextAdmins = selectedRoom.adminIds.filter((id) => id !== uidToRemove);
    if (nextAdmins.length === 0) nextAdmins.push(nextMembers[0]);
    try {
      await updateDoc(doc(db, 'chats', selectedRoom.id), {
        memberIds: nextMembers,
        adminIds: nextAdmins,
        updatedAt: serverTimestamp(),
      });
      onNotice('Member removed.');
    } catch {
      setModalError('Could not remove member.');
    }
  };

  const handleLeaveOrDeleteRoom = async () => {
    if (!user || !selectedRoom) return;
    try {
      if (selectedRoom.memberIds.length <= 1) {
        await deleteDoc(doc(db, 'chats', selectedRoom.id));
        onNotice('Conversation deleted.');
      } else {
        const nextMembers = selectedRoom.memberIds.filter((id) => id !== user.uid);
        let nextAdmins = selectedRoom.adminIds.filter((id) => id !== user.uid);
        if (nextAdmins.length === 0) nextAdmins = [nextMembers[0]];
        await updateDoc(doc(db, 'chats', selectedRoom.id), {
          memberIds: nextMembers,
          adminIds: nextAdmins,
          updatedAt: serverTimestamp(),
        });
        onNotice('Left conversation.');
      }
      setSelectedRoomId(null);
      setModal('none');
    } catch {
      setModalError('Could not leave this conversation.');
    }
  };

  if (!authReady) {
    return (
      <div className="max-w-md mx-auto py-20 px-4 flex flex-col items-center justify-center text-center gap-3">
        <Loader2 className="h-7 w-7 animate-spin text-emerald-600" />
        <p className="text-sm text-slate-600 dark:text-slate-400">Restoring your session…</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-md mx-auto py-8 sm:py-12 px-2 space-y-6">
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400">
            <MessageCircle className="h-7 w-7" />
          </div>
          <h1 className="font-display text-2xl font-semibold tracking-tight">
            Fellowship Chat
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Sign in to enjoy free one-on-one and group messaging, voice notes, clickable links, and rich video/audio/photo link sharing.
          </p>
        </div>
        <div className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200/80 dark:border-slate-800/80 p-5 sm:p-6 shadow-sm">
          <AuthPanel
            onGoogleSignIn={onGoogleSignIn}
            onSuccess={(msg) => onNotice(msg)}
          />
        </div>
      </div>
    );
  }

  const isSelectedAdmin = Boolean(selectedRoom && selectedRoom.adminIds.includes(user.uid));
  const isSelectedMuted = Boolean(selectedRoom && chatPrefs.mutedChatIds.includes(selectedRoom.id));
  const isSelectedArchived = Boolean(selectedRoom && chatPrefs.archivedChatIds.includes(selectedRoom.id));
  const otherDirectUid =
    selectedRoom?.type === 'direct' ? selectedRoom.memberIds.find((id) => id !== user.uid) : undefined;
  const fontSizeClass: Record<ChatFontSize, string> = {
    sm: 'text-[12.5px] leading-snug',
    md: 'text-[14px] leading-relaxed',
    lg: 'text-[15.5px] leading-relaxed',
  };
  const attachPreview = attachUrl.trim() ? classifyUrl(attachUrl.trim()) : null;
  const starredMessages = messages.filter((m) => chatPrefs.starredMessageIds.includes(m.id));
  const unreadTotal = rooms.filter((r) => isRoomUnread(r)).length;
  const archivedTotal = rooms.filter((r) => chatPrefs.archivedChatIds.includes(r.id)).length;

  return (
    <div className="space-y-3 pb-4">
      {/* Verification Banner */}
      {!isVerified && (
        <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/80 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
          <span>
            Verify your email (<strong>{user.email}</strong>) once to send messages, share media links, and start chats.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={verifyBusy}
              onClick={async () => {
                setVerifyBusy(true);
                try {
                  await resendVerificationEmail();
                  onNotice('Verification link sent to your email.');
                } catch {
                  onNotice('Please wait a moment before resending.');
                } finally {
                  setVerifyBusy(false);
                }
              }}
              className="rounded-full bg-amber-200/70 dark:bg-amber-900/60 px-3 py-1.5 font-medium"
            >
              Resend Link
            </button>
            <button
              type="button"
              disabled={verifyBusy}
              onClick={async () => {
                setVerifyBusy(true);
                try {
                  await onRefreshUser();
                } finally {
                  setVerifyBusy(false);
                }
              }}
              className="rounded-full bg-amber-700 text-white px-3 py-1.5 font-medium"
            >
              I&apos;ve Verified
            </button>
          </div>
        </div>
      )}

      {chatError && (
        <div className="rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-4 py-2.5 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
          <span>{chatError}</span>
          <button type="button" onClick={() => setChatError('')} className="p-0.5 shrink-0">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {micHelpMsg && (
        <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300/80 dark:border-amber-800 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="space-y-0.5">
            <p className="font-semibold">Microphone access needed</p>
            <p className="leading-relaxed opacity-90">{micHelpMsg}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleStartVoiceRecording()}
              className="rounded-full bg-amber-700 text-white px-3 py-1.5 font-semibold"
            >
              Try Again
            </button>
            <button
              type="button"
              onClick={() => setMicHelpMsg('')}
              className="p-1 opacity-70 hover:opacity-100"
              aria-label="Dismiss"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Split Messenger Shell */}
      <div className="rounded-3xl bg-white dark:bg-[#111b21] border border-slate-200/80 dark:border-[#222d34] overflow-hidden shadow-sm grid grid-cols-1 md:grid-cols-12 h-[calc(100vh-11.2rem)] min-h-[540px] max-h-[820px]">
        {/* Left Pane: Conversations */}
        <aside
          className={`md:col-span-4 border-r border-slate-200/80 dark:border-[#222d34] flex flex-col min-h-0 bg-white dark:bg-[#111b21] ${
            selectedRoom ? 'hidden md:flex' : 'flex'
          }`}
        >
          {/* List Header */}
          <div className="px-4 py-3 bg-[#008069] dark:bg-[#202c33] text-white flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-9 w-9 rounded-full bg-white/20 flex items-center justify-center text-xs font-bold shrink-0">
                {getInitials(myDisplayName)}
              </div>
              <div className="min-w-0">
                <h1 className="font-display text-base font-bold truncate leading-tight">Chats</h1>
                <p className="text-[11px] text-white/80 truncate">{myDisplayName}</p>
              </div>
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  void fetchDirectoryUsers();
                  setUserPickerSearch('');
                  setModalError('');
                  setShowEmailFallback(false);
                  setModal('new_direct');
                }}
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/15 transition-colors"
                title="New direct chat (all users)"
                aria-label="New direct chat"
              >
                <UserPlus className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  void fetchDirectoryUsers();
                  setUserPickerSearch('');
                  setGroupSelectedUids([]);
                  setModalError('');
                  setModal('new_group');
                }}
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/15 transition-colors"
                title="New group"
                aria-label="New group chat"
              >
                <Users className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setModalError('');
                  setModal('settings');
                }}
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/15 transition-colors"
                title="Chat settings"
                aria-label="Chat settings"
              >
                <Settings className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Search & Filters */}
          <div className="p-2.5 space-y-2 border-b border-slate-100 dark:border-[#222d34] shrink-0">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={roomSearch}
                onChange={(e) => setRoomSearch(e.target.value)}
                placeholder="Search chats..."
                className="w-full rounded-full bg-slate-100 dark:bg-[#202c33] pl-9 pr-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
              />
            </div>
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {([
                { id: 'all', label: 'All' },
                { id: 'unread', label: unreadTotal > 0 ? `Unread ${unreadTotal}` : 'Unread' },
                { id: 'direct', label: 'Direct' },
                { id: 'group', label: 'Groups' },
                ...(archivedTotal > 0 ? [{ id: 'archived' as RoomFilter, label: `Archived ${archivedTotal}` }] : []),
              ] as { id: RoomFilter; label: string }[]).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setRoomFilter(f.id)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition-colors ${
                    roomFilter === f.id
                      ? 'bg-[#d9fdd3] dark:bg-[#0a332c] text-[#008069] dark:text-[#00a884]'
                      : 'bg-slate-100 dark:bg-[#202c33] text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {/* Room List */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-[#222d34]/70">
            {loadingRooms ? (
              <div className="p-6 text-center text-xs text-slate-500">Loading conversations…</div>
            ) : filteredRooms.length === 0 ? (
              <div className="p-6 text-center space-y-3">
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {roomSearch
                    ? 'No conversations match your search.'
                    : roomFilter === 'all'
                      ? 'No conversations yet. Tap New Chat to pick any app user directly.'
                      : 'No conversations in this filter.'}
                </p>
                {!roomSearch && roomFilter === 'all' && (
                  <div className="flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        void fetchDirectoryUsers();
                        setUserPickerSearch('');
                        setModalError('');
                        setModal('new_direct');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#008069] hover:bg-[#016b58] text-white px-4 py-1.5 text-xs font-semibold"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      New Chat
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void fetchDirectoryUsers();
                        setUserPickerSearch('');
                        setGroupSelectedUids([]);
                        setModalError('');
                        setModal('new_group');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-[#202c33] px-4 py-1.5 text-xs font-semibold"
                    >
                      <Users className="h-3.5 w-3.5" />
                      New Group
                    </button>
                  </div>
                )}
              </div>
            ) : (
              filteredRooms.map((room) => {
                const active = room.id === selectedRoomId;
                const title = getRoomDisplayTitle(room);
                const muted = chatPrefs.mutedChatIds.includes(room.id);
                const unread = isRoomUnread(room);
                const draft = chatPrefs.draftsByRoom[room.id];
                return (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => setSelectedRoomId(room.id)}
                    className={`w-full px-3.5 py-2.5 flex items-center gap-3 text-left transition-colors ${
                      active
                        ? 'bg-slate-100 dark:bg-[#2a3942]'
                        : 'hover:bg-slate-50 dark:hover:bg-[#202c33]/70'
                    }`}
                  >
                    <div
                      className={`h-11 w-11 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                        room.type === 'group'
                          ? 'bg-emerald-100 dark:bg-[#0a332c] text-[#008069] dark:text-[#00a884]'
                          : 'bg-slate-200 dark:bg-[#2a3942] text-slate-700 dark:text-slate-100'
                      }`}
                    >
                      {room.type === 'group' ? <Users className="h-5 w-5" /> : getInitials(title)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[14px] font-semibold truncate flex items-center gap-1.5">
                          <span className="truncate">{title}</span>
                          {muted && <BellOff className="h-3 w-3 text-slate-400 shrink-0" />}
                        </span>
                        <span
                          className={`text-[10.5px] tabular-nums shrink-0 ${
                            unread ? 'text-[#00a884] font-semibold' : 'text-slate-400'
                          }`}
                        >
                          {formatChatTimestamp(room.lastMessageAt)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <p className="text-xs text-slate-500 dark:text-[#8696a0] truncate">
                          {draft ? (
                            <>
                              <span className="text-[#00a884] font-medium">Draft: </span>
                              {draft}
                            </>
                          ) : (
                            room.lastMessageText || 'No messages yet'
                          )}
                        </p>
                        {unread && (
                          <span className="h-2.5 w-2.5 rounded-full bg-[#00a884] shrink-0" aria-label="Unread messages" />
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Pane: Active Thread */}
        <section
          className={`md:col-span-8 flex flex-col min-h-0 relative ${getWallpaperClasses(chatPrefs.wallpaper)} ${
            selectedRoom ? 'flex' : 'hidden md:flex'
          }`}
        >
          {!selectedRoom ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4">
              <div className="h-16 w-16 rounded-full bg-[#008069]/15 dark:bg-[#00a884]/15 text-[#008069] dark:text-[#00a884] flex items-center justify-center">
                <MessageCircle className="h-8 w-8" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-display text-lg font-bold">Righteous Living Fellowship</h2>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-sm leading-relaxed">
                  Tap any member to start a private chat, or share HTTPS links to videos, audios, photos, and PDFs inline at zero storage cost.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  void fetchDirectoryUsers();
                  setUserPickerSearch('');
                  setModalError('');
                  setModal('new_direct');
                }}
                className="inline-flex items-center gap-2 rounded-full bg-[#008069] hover:bg-[#016b58] text-white px-5 py-2.5 text-xs font-semibold shadow-sm"
              >
                <UserPlus className="h-4 w-4" />
                Browse All Users
              </button>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <div className="px-3 py-2.5 bg-[#008069] dark:bg-[#202c33] text-white flex items-center justify-between gap-2 shrink-0 relative z-20">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => setSelectedRoomId(null)}
                    className="md:hidden flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/15 shrink-0"
                    aria-label="Back to chats"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditRoomName(selectedRoom.name);
                      setEditRoomDesc(selectedRoom.description || '');
                      setModalError('');
                      setModal('info');
                    }}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                  >
                    <div className="h-9 w-9 rounded-full bg-white/20 flex items-center justify-center text-xs font-bold shrink-0">
                      {selectedRoom.type === 'group' ? (
                        <Users className="h-4 w-4" />
                      ) : (
                        getInitials(getRoomDisplayTitle(selectedRoom))
                      )}
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-[14.5px] font-semibold truncate leading-tight">
                        {getRoomDisplayTitle(selectedRoom)}
                      </h2>
                      <p className="text-[11px] text-white/80 truncate leading-tight">
                        {getRoomSubtitle(selectedRoom)}
                      </p>
                    </div>
                  </button>
                </div>
                <div className="flex items-center gap-0.5 shrink-0 relative">
                  <button
                    type="button"
                    onClick={() => {
                      setMessageSearchOpen((p) => !p);
                      setMessageSearch('');
                    }}
                    className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/15"
                    title="Search in chat"
                    aria-label="Search messages"
                  >
                    <Search className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleMute(selectedRoom.id)}
                    className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/15"
                    title={isSelectedMuted ? 'Unmute' : 'Mute'}
                    aria-label={isSelectedMuted ? 'Unmute chat' : 'Mute chat'}
                  >
                    {isSelectedMuted ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMenuOpen((p) => !p)}
                    className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/15"
                    aria-label="Chat options"
                  >
                    <MoreVertical className="h-4 w-4" />
                  </button>
                  {menuOpen && (
                    <>
                      <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
                      <div className="absolute right-0 top-10 z-40 w-48 rounded-2xl bg-white dark:bg-[#233138] text-slate-800 dark:text-[#e9edef] shadow-xl border border-slate-200 dark:border-slate-700 py-1.5 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            setEditRoomName(selectedRoom.name);
                            setEditRoomDesc(selectedRoom.description || '');
                            setModal('info');
                          }}
                          className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-white/5"
                        >
                          <Info className="h-3.5 w-3.5" />
                          {selectedRoom.type === 'group' ? 'Group info' : 'Contact info'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            setModal('starred');
                          }}
                          className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-white/5"
                        >
                          <Star className="h-3.5 w-3.5" />
                          Starred ({starredMessages.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            handleToggleArchive(selectedRoom.id);
                          }}
                          className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-white/5"
                        >
                          <Archive className="h-3.5 w-3.5" />
                          {isSelectedArchived ? 'Unarchive chat' : 'Archive chat'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMenuOpen(false);
                            setModal('settings');
                          }}
                          className="w-full px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-white/5"
                        >
                          <Settings className="h-3.5 w-3.5" />
                          Chat settings
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>

              {/* In-chat Search Bar */}
              {messageSearchOpen && (
                <div className="px-3 py-2 bg-white dark:bg-[#1f2c34] border-b border-slate-200 dark:border-slate-700 flex items-center gap-2 shrink-0">
                  <Search className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  <input
                    type="text"
                    value={messageSearch}
                    onChange={(e) => setMessageSearch(e.target.value)}
                    placeholder="Search messages in this chat..."
                    className="flex-1 bg-transparent text-xs focus:outline-none"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setMessageSearch('');
                      setMessageSearchOpen(false);
                    }}
                    className="p-1 text-slate-400 hover:text-slate-600"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Pinned Message Banner */}
              {pinnedMessages.length > 0 && !messageSearchOpen && (
                <div className="px-3.5 py-1.5 bg-white/95 dark:bg-[#182229]/95 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 text-xs shrink-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <Pin className="h-3.5 w-3.5 text-[#00a884] shrink-0" />
                    <span className="truncate text-slate-700 dark:text-slate-200">
                      <strong>{pinnedMessages[pinnedMessages.length - 1].senderName}: </strong>
                      {pinnedMessages[pinnedMessages.length - 1].text}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleTogglePinMessage(pinnedMessages[pinnedMessages.length - 1])}
                    className="text-slate-400 hover:text-slate-600 shrink-0"
                    title="Unpin"
                  >
                    <PinOff className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Messages Feed */}
              <div
                className="flex-1 overflow-y-auto px-3 sm:px-5 py-3 space-y-1.5"
                onClick={() => setActionMsgId(null)}
              >
                {visibleMessages.length === 0 ? (
                  <div className="h-full flex items-center justify-center">
                    <span className="rounded-xl bg-white/85 dark:bg-[#182229]/90 px-4 py-2 text-xs text-slate-500 dark:text-slate-300 shadow-sm">
                      {messageSearch ? 'No matching messages.' : 'Say hello or tap the clip icon to share a video, audio, or photo link.'}
                    </span>
                  </div>
                ) : (
                  visibleMessages.map((msg, idx) => {
                    const isMine = msg.senderId === user.uid;
                    const lightBubble = isMine ? isLightMineBubble(chatPrefs.bubbleTone) : true;
                    const canDelete = isMine || isSelectedAdmin;
                    const isStarred = chatPrefs.starredMessageIds.includes(msg.id);
                    const dateLabel = formatDateDivider(msg.createdAt);
                    const prevDateLabel = idx > 0 ? formatDateDivider(visibleMessages[idx - 1].createdAt) : '';
                    const showDate = dateLabel !== prevDateLabel;
                    const detectedLinks =
                      msg.type === 'text' && chatPrefs.autoPreviewMedia
                        ? extractMediaLinksFromText(msg.text || '')
                        : [];
                    const reactionsEntries = Object.entries(msg.reactions || {}).filter(
                      ([, uids]) => Array.isArray(uids) && uids.length > 0,
                    );
                    const seenByOther = (msg.readBy || []).some((id) => id !== user.uid);
                    const menuVisible = actionMsgId === msg.id;

                    return (
                      <div key={msg.id}>
                        {showDate && (
                          <div className="flex justify-center my-2.5">
                            <span className="rounded-lg bg-white/90 dark:bg-[#182229]/90 px-3 py-1 text-[10.5px] font-medium text-slate-600 dark:text-[#8696a0] shadow-sm">
                              {dateLabel}
                            </span>
                          </div>
                        )}
                        <div className={`flex flex-col ${isMine ? 'items-end' : 'items-start'} relative`}>
                          <div
                            onClick={(e) => {
                              e.stopPropagation();
                              setActionMsgId(menuVisible ? null : msg.id);
                            }}
                            className={`max-w-[86%] sm:max-w-[72%] rounded-2xl px-3 py-1.5 shadow-[0_1px_1.5px_rgba(11,20,26,0.12)] cursor-pointer transition-all ${
                              isMine ? 'rounded-tr-sm' : 'rounded-tl-sm'
                            } ${getBubbleClasses(chatPrefs.bubbleTone, isMine)} ${
                              menuVisible ? 'ring-2 ring-[#00a884]/70' : ''
                            }`}
                          >
                            {msg.forwardedFrom && (
                              <p className="text-[10.5px] italic opacity-70 flex items-center gap-1 mb-0.5">
                                <Forward className="h-3 w-3" />
                                Forwarded
                              </p>
                            )}
                            {selectedRoom.type === 'group' && !isMine && (
                              <p className="text-[11px] font-bold text-[#008069] dark:text-[#53bdeb] mb-0.5">
                                {msg.senderName}
                              </p>
                            )}
                            {msg.replyToText && (
                              <div
                                className={`mb-1.5 rounded-lg border-l-[3px] border-[#00a884] px-2.5 py-1 text-[11px] ${
                                  lightBubble ? 'bg-black/[0.06] dark:bg-black/25' : 'bg-white/15'
                                }`}
                              >
                                <span className="font-semibold block text-[#008069] dark:text-[#00a884]">
                                  {msg.replyToSender || 'Reply'}
                                </span>
                                <span className="opacity-80 line-clamp-2">{msg.replyToText}</span>
                              </div>
                            )}
                            {msg.type === 'voice' && msg.voiceData ? (
                              <VoiceNoteBubble
                                src={msg.voiceData}
                                durationSec={msg.voiceDurationSec}
                                lightBubble={lightBubble}
                              />
                            ) : (() => {
                              const captionText =
                                detectedLinks.length > 0
                                  ? stripRenderedUrlsFromText(msg.text || '', detectedLinks)
                                  : msg.text || '';
                              return (
                                <>
                                  {captionText && (
                                    <p className={`${fontSizeClass[chatPrefs.fontSize]} whitespace-pre-wrap break-words`}>
                                      <RichMessageText
                                        text={captionText}
                                        lightBubble={lightBubble}
                                        onOpenBibleRef={onOpenBibleRef}
                                      />
                                    </p>
                                  )}
                                  {detectedLinks.map((lnk) => (
                                    <ChatMediaAttachment
                                      key={lnk.href}
                                      link={lnk}
                                      lightBubble={lightBubble}
                                      backendBaseUrl={backendBaseUrl}
                                      activeFloatingId={floatingMedia?.id || null}
                                      onOpenFloating={setFloatingMedia}
                                      onCloseFloating={() => setFloatingMedia(null)}
                                    />
                                  ))}
                                </>
                              );
                            })()}

                            {/* Footer metadata (edited, pin, star, time, check ticks) */}
                            <div
                              className={`mt-0.5 flex items-center justify-end gap-1 text-[10px] tabular-nums ${
                                lightBubble ? 'text-slate-500 dark:text-white/60' : 'text-white/75'
                              }`}
                            >
                              {msg.pinned && <Pin className="h-2.5 w-2.5 text-[#00a884]" />}
                              {isStarred && <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" />}
                              {Boolean(msg.editedAt) && <span className="italic">edited</span>}
                              <span>{formatBubbleTime(msg.createdAt)}</span>
                              {isMine && (
                                seenByOther ? (
                                  <CheckCheck className="h-3.5 w-3.5 text-[#53bdeb]" />
                                ) : (
                                  <Check className="h-3.5 w-3.5 opacity-70" />
                                )
                              )}
                            </div>
                          </div>

                          {/* Reaction pills under bubble */}
                          {reactionsEntries.length > 0 && (
                            <div className="flex flex-wrap gap-1 -mt-1.5 px-1.5 z-10">
                              {reactionsEntries.map(([emoji, uids]) => {
                                const mine = uids.includes(user.uid);
                                return (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void handleToggleReaction(msg, emoji);
                                    }}
                                    className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] shadow-sm border ${
                                      mine
                                        ? 'bg-[#d9fdd3] dark:bg-[#0a332c] border-[#00a884]/50'
                                        : 'bg-white dark:bg-[#202c33] border-slate-200 dark:border-slate-700'
                                    }`}
                                  >
                                    <span>{emoji}</span>
                                    {uids.length > 1 && <span className="text-[10px] font-semibold">{uids.length}</span>}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {/* Tap Action Bar */}
                          {menuVisible && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="mt-1 mb-1 z-20 rounded-2xl bg-white dark:bg-[#233138] border border-slate-200 dark:border-slate-700 shadow-lg p-1.5 space-y-1.5 max-w-[94%]"
                            >
                              <div className="flex items-center gap-1 px-1">
                                {QUICK_REACTIONS.map((emoji) => (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={() => void handleToggleReaction(msg, emoji)}
                                    className="h-7 w-7 rounded-full hover:bg-slate-100 dark:hover:bg-white/10 text-base flex items-center justify-center transition-transform active:scale-125"
                                  >
                                    {emoji}
                                  </button>
                                ))}
                              </div>
                              <div className="flex flex-wrap items-center gap-1 border-t border-slate-100 dark:border-white/10 pt-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReplyTarget(msg);
                                    setEditingMsg(null);
                                    setActionMsgId(null);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] hover:bg-slate-100 dark:hover:bg-white/10"
                                >
                                  <Reply className="h-3 w-3" /> Reply
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleCopyMessage(msg.text || '')}
                                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] hover:bg-slate-100 dark:hover:bg-white/10"
                                >
                                  <Copy className="h-3 w-3" /> Copy
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setForwardMsg(msg);
                                    setModal('forward');
                                    setActionMsgId(null);
                                  }}
                                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] hover:bg-slate-100 dark:hover:bg-white/10"
                                >
                                  <Forward className="h-3 w-3" /> Forward
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleTogglePinMessage(msg)}
                                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] hover:bg-slate-100 dark:hover:bg-white/10"
                                >
                                  {msg.pinned ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
                                  {msg.pinned ? 'Unpin' : 'Pin'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleStarMessage(msg.id)}
                                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] hover:bg-slate-100 dark:hover:bg-white/10"
                                >
                                  <Star className={`h-3 w-3 ${isStarred ? 'fill-amber-400 text-amber-400' : ''}`} />
                                  {isStarred ? 'Unstar' : 'Star'}
                                </button>
                                {isMine && msg.type === 'text' && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingMsg(msg);
                                      setReplyTarget(null);
                                      setDraftText(msg.text);
                                      setActionMsgId(null);
                                    }}
                                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] hover:bg-slate-100 dark:hover:bg-white/10"
                                  >
                                    <Edit3 className="h-3 w-3" /> Edit
                                  </button>
                                )}
                                {canDelete && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteMessage(msg)}
                                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40"
                                  >
                                    <Trash2 className="h-3 w-3" /> Delete
                                  </button>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Reply / Edit Strip */}
              {(replyTarget || editingMsg) && (
                <div className="px-3.5 py-2 bg-white dark:bg-[#202c33] border-t border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-xs shrink-0">
                  <div className="min-w-0 truncate border-l-[3px] border-[#00a884] pl-2.5 text-slate-700 dark:text-slate-200">
                    {editingMsg ? (
                      <>
                        <strong className="text-[#00a884]">Editing message: </strong>
                        {editingMsg.text}
                      </>
                    ) : (
                      <>
                        <strong className="text-[#00a884]">Replying to {replyTarget?.senderName}: </strong>
                        {replyTarget?.type === 'voice' ? 'Voice note' : replyTarget?.text}
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setReplyTarget(null);
                      setEditingMsg(null);
                      if (editingMsg) setDraftText('');
                    }}
                    className="p-1 text-slate-400 hover:text-slate-600 shrink-0"
                    aria-label="Cancel"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Composer */}
              <div className="px-2.5 py-2 bg-[#f0f2f5] dark:bg-[#202c33] border-t border-slate-200/80 dark:border-[#2a3942] flex items-end gap-1.5 shrink-0">
                {recording ? (
                  <div className="flex-1 flex items-center justify-between gap-3 rounded-full bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 px-4 py-2">
                    <div className="flex items-center gap-2 text-xs text-red-700 dark:text-red-300 font-medium tabular-nums">
                      <span className="h-2.5 w-2.5 rounded-full bg-red-500 animate-pulse" />
                      Recording · {formatTime(recordSec)} / {formatTime(MAX_VOICE_SECONDS)}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => stopVoiceRecording(true)}
                        className="rounded-full px-3 py-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => stopVoiceRecording(false)}
                        className="inline-flex items-center gap-1 rounded-full bg-[#008069] text-white px-3.5 py-1 text-xs font-semibold"
                      >
                        <Square className="h-3 w-3 fill-current" />
                        Send
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setAttachUrl('');
                        setAttachCaption('');
                        setModalError('');
                        setModal('attach_link');
                      }}
                      className="flex h-10 w-10 items-center justify-center rounded-full text-slate-600 dark:text-[#8696a0] hover:bg-slate-200/70 dark:hover:bg-white/10 shrink-0"
                      title="Share video, audio, photo, or file link"
                      aria-label="Share media link"
                    >
                      <Paperclip className="h-5 w-5" />
                    </button>
                    <textarea
                      rows={1}
                      maxLength={2000}
                      value={draftText}
                      onChange={(e) => handleDraftChange(e.target.value)}
                      onKeyDown={(e) => {
                        if (chatPrefs.enterToSend && e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void handleSendText();
                        }
                      }}
                      placeholder="Message or paste https:// media link..."
                      className="flex-1 resize-none rounded-3xl bg-white dark:bg-[#2a3942] px-4 py-2.5 text-sm max-h-28 focus:outline-none focus:ring-1 focus:ring-[#00a884]"
                    />
                    {draftText.trim() ? (
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() => void handleSendText()}
                        className="flex h-10 w-10 items-center justify-center rounded-full bg-[#00a884] text-white hover:bg-[#008069] disabled:opacity-50 shrink-0 transition-colors shadow-sm"
                        aria-label="Send message"
                      >
                        {editingMsg ? <Check className="h-5 w-5" /> : <Send className="h-4 w-4" />}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() => void handleStartVoiceRecording()}
                        className="flex h-10 w-10 items-center justify-center rounded-full bg-[#00a884] text-white hover:bg-[#008069] shrink-0 transition-colors shadow-sm"
                        title="Record voice note (up to 45s)"
                        aria-label="Record voice note"
                      >
                        <Mic className="h-4 w-4" />
                      </button>
                    )}
                  </>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {/* Modals */}
      {modal !== 'none' && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
          onClick={() => setModal('none')}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-[#1f2c34] border border-slate-200 dark:border-[#2a3942] shadow-2xl p-5 space-y-4 max-h-[88vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-lg font-bold">
                {modal === 'new_direct' && 'New Chat'}
                {modal === 'new_group' && 'New Group'}
                {modal === 'settings' && 'Chat Settings'}
                {modal === 'info' && (selectedRoom?.type === 'group' ? 'Group Info' : 'Contact Info')}
                {modal === 'attach_link' && 'Share Media / File Link'}
                {modal === 'forward' && 'Forward Message'}
                {modal === 'starred' && 'Starred Messages'}
              </h3>
              <button
                type="button"
                onClick={() => setModal('none')}
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-white/10"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {modalError && (
              <p className="rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                {modalError}
              </p>
            )}

            {/* New Direct Chat: Browse & tap any registered user */}
            {modal === 'new_direct' && (
              <div className="space-y-3.5">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={userPickerSearch}
                      onChange={(e) => setUserPickerSearch(e.target.value)}
                      placeholder="Search app users by name..."
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent pl-9 pr-3 py-2 text-xs focus:border-[#00a884] focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void fetchDirectoryUsers()}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 dark:bg-white/10"
                    title="Refresh users list"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loadingDirectory ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-white/10 rounded-2xl border border-slate-200/80 dark:border-white/10">
                  {loadingDirectory ? (
                    <div className="p-6 text-center text-xs text-slate-500">Loading app users…</div>
                  ) : directoryError ? (
                    <div className="p-4 text-center text-xs text-red-600 dark:text-red-400 break-words">
                      {directoryError}
                    </div>
                  ) : pickerUsers.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500 leading-relaxed">
                      {userPickerSearch
                        ? 'No users match your search.'
                        : 'No other verified members listed yet. Existing members appear here once they open the updated app while signed in and verified.'}
                    </div>
                  ) : (
                    pickerUsers.map((person) => (
                      <button
                        key={person.uid}
                        type="button"
                        disabled={modalBusy}
                        onClick={() => void startDirectChatWithProfile(person.uid, person.displayName || 'Friend')}
                        className="w-full px-3.5 py-2.5 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-white/5 text-left transition-colors disabled:opacity-50"
                      >
                        <div className="h-9 w-9 rounded-full bg-emerald-100 dark:bg-[#0a332c] text-[#008069] dark:text-[#00a884] flex items-center justify-center text-xs font-bold shrink-0">
                          {getInitials(person.displayName || 'F')}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold truncate">{person.displayName}</p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {person.statusText || 'Tap to message'}
                          </p>
                        </div>
                        <MessageCircle className="h-4 w-4 text-[#00a884] shrink-0" />
                      </button>
                    ))
                  )}
                </div>

                {/* Optional email lookup toggle */}
                <button
                  type="button"
                  onClick={() => setShowEmailFallback((p) => !p)}
                  className="text-[11px] font-medium text-[#008069] dark:text-[#00a884] hover:underline"
                >
                  {showEmailFallback ? 'Hide email lookup' : 'Can’t see someone? Find by email'}
                </button>
                {showEmailFallback && (
                  <div className="flex gap-2">
                    <input
                      type="email"
                      value={directEmail}
                      onChange={(e) => setDirectEmail(e.target.value)}
                      placeholder="friend@example.com"
                      className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                    />
                    <button
                      type="button"
                      disabled={modalBusy}
                      onClick={() => void handleLookupByEmailFallback()}
                      className="rounded-full bg-[#008069] text-white px-4 py-2 text-xs font-semibold shrink-0 disabled:opacity-50"
                    >
                      Find
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* New Group Chat: Tap checkboxes from directory */}
            {modal === 'new_group' && (
              <div className="space-y-3">
                <input
                  type="text"
                  maxLength={80}
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="Group name *"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm focus:border-[#00a884] focus:outline-none"
                />
                <input
                  type="text"
                  maxLength={240}
                  value={groupDesc}
                  onChange={(e) => setGroupDesc(e.target.value)}
                  placeholder="Description (optional)"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm focus:border-[#00a884] focus:outline-none"
                />
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Select Members ({groupSelectedUids.length} selected)
                  </p>
                  <input
                    type="text"
                    value={userPickerSearch}
                    onChange={(e) => setUserPickerSearch(e.target.value)}
                    placeholder="Filter users..."
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-1.5 text-xs"
                  />
                  <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-white/10 rounded-xl border border-slate-200/80 dark:border-white/10">
                    {pickerUsers.length === 0 ? (
                      <p className="p-4 text-center text-xs text-slate-500">No members found.</p>
                    ) : (
                      pickerUsers.map((person) => {
                        const checked = groupSelectedUids.includes(person.uid);
                        return (
                          <button
                            key={person.uid}
                            type="button"
                            onClick={() =>
                              setGroupSelectedUids((prev) =>
                                checked ? prev.filter((id) => id !== person.uid) : [...prev, person.uid],
                              )
                            }
                            className="w-full px-3 py-2 flex items-center gap-2.5 hover:bg-slate-50 dark:hover:bg-white/5 text-left"
                          >
                            <span
                              className={`h-5 w-5 rounded-full flex items-center justify-center border shrink-0 ${
                                checked ? 'bg-[#00a884] border-[#00a884] text-white' : 'border-slate-300 dark:border-slate-600'
                              }`}
                            >
                              {checked && <Check className="h-3 w-3" />}
                            </span>
                            <span className="text-xs font-semibold truncate">{person.displayName}</span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={modalBusy}
                  onClick={() => void handleCreateGroupChat()}
                  className="w-full rounded-full bg-[#008069] hover:bg-[#016b58] text-white py-2.5 text-sm font-semibold disabled:opacity-50"
                >
                  {modalBusy ? 'Creating…' : 'Create Group'}
                </button>
              </div>
            )}

            {/* Zero-cost HTTPS Media / File Link Composer */}
            {modal === 'attach_link' && (
              <div className="space-y-3">
                <p className="text-xs text-slate-500 dark:text-slate-300 leading-relaxed">
                  Paste any <strong>https://</strong> link to a video, audio file, photo, PDF, Google Drive file, Dropbox file, or YouTube video. It delivers automatically as playable media inside the chat — <strong>zero Firebase Storage cost</strong>.
                </p>
                <input
                  type="text"
                  value={attachUrl}
                  onChange={(e) => setAttachUrl(e.target.value)}
                  placeholder="https://... (video, audio, image, PDF, Drive, YouTube)"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm focus:border-[#00a884] focus:outline-none"
                  autoFocus
                />
                <input
                  type="text"
                  maxLength={500}
                  value={attachCaption}
                  onChange={(e) => setAttachCaption(e.target.value)}
                  placeholder="Optional caption..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm focus:border-[#00a884] focus:outline-none"
                />
                {attachPreview && (
                  <div className="rounded-2xl bg-slate-100 dark:bg-[#111b21] p-2.5">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-[#00a884] mb-1">
                      Live Preview ({attachPreview.mediaKind})
                    </p>
                    <ChatMediaAttachment
                      link={attachPreview}
                      lightBubble
                      backendBaseUrl={backendBaseUrl}
                      activeFloatingId={floatingMedia?.id || null}
                      onOpenFloating={setFloatingMedia}
                      onCloseFloating={() => setFloatingMedia(null)}
                    />
                  </div>
                )}
                <button
                  type="button"
                  disabled={modalBusy || !attachUrl.trim()}
                  onClick={() => void handleSendAttachedLink()}
                  className="w-full rounded-full bg-[#008069] hover:bg-[#016b58] text-white py-2.5 text-sm font-semibold disabled:opacity-50"
                >
                  {modalBusy ? 'Sending…' : 'Send Media to Chat'}
                </button>
              </div>
            )}

            {/* Forward Message */}
            {modal === 'forward' && forwardMsg && (
              <div className="space-y-2 max-h-80 overflow-y-auto">
                <p className="text-xs text-slate-500">Choose a conversation to forward to:</p>
                {rooms.map((room) => (
                  <button
                    key={room.id}
                    type="button"
                    disabled={modalBusy}
                    onClick={() => void handleForwardToRoom(room)}
                    className="w-full px-3 py-2.5 rounded-xl flex items-center gap-3 hover:bg-slate-100 dark:hover:bg-white/5 text-left"
                  >
                    <div className="h-9 w-9 rounded-full bg-emerald-100 dark:bg-[#0a332c] text-[#008069] dark:text-[#00a884] flex items-center justify-center text-xs font-bold shrink-0">
                      {room.type === 'group' ? <Users className="h-4 w-4" /> : getInitials(getRoomDisplayTitle(room))}
                    </div>
                    <span className="text-sm font-medium truncate">{getRoomDisplayTitle(room)}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Starred Messages */}
            {modal === 'starred' && (
              <div className="space-y-2.5 max-h-80 overflow-y-auto">
                {starredMessages.length === 0 ? (
                  <p className="text-xs text-slate-500 py-6 text-center">
                    No starred messages in this chat yet. Tap any message and choose Star.
                  </p>
                ) : (
                  starredMessages.map((m) => (
                    <div key={m.id} className="rounded-xl bg-slate-100 dark:bg-[#111b21] p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-[#00a884] font-semibold">
                        <span>{m.senderName}</span>
                        <span>{formatChatTimestamp(m.createdAt)}</span>
                      </div>
                      <p className="whitespace-pre-wrap break-words">{m.text}</p>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Chat Settings (comprehensive free messenger settings) */}
            {modal === 'settings' && (
              <div className="space-y-4">
                <div className="space-y-2.5 pb-3 border-b border-slate-100 dark:border-white/10">
                  <p className="text-xs font-bold text-[#008069] dark:text-[#00a884] uppercase tracking-wide">Profile</p>
                  <input
                    type="text"
                    maxLength={60}
                    value={editDisplayName}
                    onChange={(e) => setEditDisplayName(e.target.value)}
                    placeholder="Display name"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm"
                  />
                  <input
                    type="text"
                    maxLength={120}
                    value={editStatusText}
                    onChange={(e) => setEditStatusText(e.target.value)}
                    placeholder="About / Status line"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm"
                  />
                  <textarea
                    rows={2}
                    maxLength={240}
                    value={editBio}
                    onChange={(e) => setEditBio(e.target.value)}
                    placeholder="Short bio (optional)"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm"
                  />
                </div>

                <div className="space-y-2.5">
                  <p className="text-xs font-bold text-[#008069] dark:text-[#00a884] uppercase tracking-wide">Appearance</p>
                  <div>
                    <p className="text-[11px] text-slate-500 mb-1.5">Chat Wallpaper</p>
                    <div className="grid grid-cols-5 gap-1.5">
                      {([
                        { id: 'doodle', label: 'Pattern', bg: '#0b141a' },
                        { id: 'emerald', label: 'Forest', bg: '#0a1d19' },
                        { id: 'midnight', label: 'Night', bg: '#132238' },
                        { id: 'sand', label: 'Sand', bg: '#e5d5be' },
                        { id: 'plain', label: 'Plain', bg: '#374151' },
                      ] as { id: ChatWallpaper; label: string; bg: string }[]).map((w) => (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => updateChatPrefs({ wallpaper: w.id })}
                          className={`rounded-xl p-1.5 border text-[10px] font-medium flex flex-col items-center gap-1 ${
                            chatPrefs.wallpaper === w.id ? 'border-[#00a884] bg-[#00a884]/10' : 'border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <span className="h-4 w-full rounded-md" style={{ background: w.bg }} />
                          {w.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500 mb-1.5">Bubble Color</p>
                    <div className="grid grid-cols-4 gap-2">
                      {([
                        { id: 'emerald', label: 'Emerald', swatch: '#005c4b' },
                        { id: 'default', label: 'Theme', swatch: 'var(--accent)' },
                        { id: 'sky', label: 'Ocean', swatch: '#0d4a73' },
                        { id: 'gold', label: 'Warm', swatch: '#92400e' },
                      ] as { id: ChatBubbleTone; label: string; swatch: string }[]).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateChatPrefs({ bubbleTone: opt.id })}
                          className={`rounded-xl border px-2 py-1.5 flex flex-col items-center gap-1 text-[10.5px] font-medium ${
                            chatPrefs.bubbleTone === opt.id ? 'border-[#00a884] bg-[#00a884]/10' : 'border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <span className="h-4 w-4 rounded-full" style={{ background: opt.swatch }} />
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-[11px] text-slate-500 mb-1.5">Message Text Size</p>
                    <div className="grid grid-cols-3 gap-2">
                      {([
                        { id: 'sm', label: 'Small' },
                        { id: 'md', label: 'Medium' },
                        { id: 'lg', label: 'Large' },
                      ] as { id: ChatFontSize; label: string }[]).map((sz) => (
                        <button
                          key={sz.id}
                          type="button"
                          onClick={() => updateChatPrefs({ fontSize: sz.id })}
                          className={`rounded-xl border py-1.5 text-xs font-medium ${
                            chatPrefs.fontSize === sz.id ? 'border-[#00a884] bg-[#00a884]/10 text-[#00a884]' : 'border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {sz.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-white/10 text-xs">
                  <p className="font-bold text-[#008069] dark:text-[#00a884] uppercase tracking-wide">Privacy &amp; Controls</p>
                  <label className="flex items-center justify-between gap-3 cursor-pointer">
                    <span>Enter key sends message</span>
                    <input
                      type="checkbox"
                      checked={chatPrefs.enterToSend}
                      onChange={(e) => updateChatPrefs({ enterToSend: e.target.checked })}
                      className="h-4 w-4 accent-[#00a884]"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-3 cursor-pointer">
                    <span>Auto-display HTTPS videos, audios &amp; photos</span>
                    <input
                      type="checkbox"
                      checked={chatPrefs.autoPreviewMedia}
                      onChange={(e) => updateChatPrefs({ autoPreviewMedia: e.target.checked })}
                      className="h-4 w-4 accent-[#00a884]"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-3 cursor-pointer">
                    <span>Read receipts (double check ticks)</span>
                    <input
                      type="checkbox"
                      checked={chatPrefs.sendReadReceipts}
                      onChange={(e) => updateChatPrefs({ sendReadReceipts: e.target.checked })}
                      className="h-4 w-4 accent-[#00a884]"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-3 cursor-pointer">
                    <span>Notification sound alerts</span>
                    <input
                      type="checkbox"
                      checked={chatPrefs.notificationSound}
                      onChange={(e) => updateChatPrefs({ notificationSound: e.target.checked })}
                      className="h-4 w-4 accent-[#00a884]"
                    />
                  </label>
                </div>

                {chatPrefs.blockedUids.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 dark:border-white/10 space-y-1.5">
                    <p className="text-[11px] font-bold text-slate-500">Blocked / Hidden Users ({chatPrefs.blockedUids.length})</p>
                    {chatPrefs.blockedUids.map((uid) => (
                      <div key={uid} className="flex items-center justify-between text-xs py-1">
                        <span>{profileCache[uid]?.displayName || 'Hidden user'}</span>
                        <button
                          type="button"
                          onClick={() => handleToggleBlockUser(uid, profileCache[uid]?.displayName || 'user')}
                          className="text-[#00a884] font-semibold hover:underline"
                        >
                          Unblock
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  disabled={modalBusy}
                  onClick={() => void handleSaveProfileSettings()}
                  className="w-full rounded-full bg-[#008069] hover:bg-[#016b58] text-white py-2.5 text-sm font-semibold disabled:opacity-50"
                >
                  {modalBusy ? 'Saving…' : 'Save Profile & Settings'}
                </button>
              </div>
            )}

            {/* Room Info & Members */}
            {modal === 'info' && selectedRoom && (
              <div className="space-y-4">
                {selectedRoom.type === 'group' && isSelectedAdmin ? (
                  <div className="space-y-2.5">
                    <input
                      type="text"
                      maxLength={80}
                      value={editRoomName}
                      onChange={(e) => setEditRoomName(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm"
                    />
                    <input
                      type="text"
                      maxLength={240}
                      value={editRoomDesc}
                      onChange={(e) => setEditRoomDesc(e.target.value)}
                      placeholder="Group description"
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm"
                    />
                    <button
                      type="button"
                      disabled={modalBusy}
                      onClick={() => void handleSaveGroupInfo()}
                      className="rounded-full bg-[#008069] text-white px-4 py-1.5 text-xs font-semibold"
                    >
                      Update Details
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-3">
                    <div className="h-12 w-12 rounded-full bg-emerald-100 dark:bg-[#0a332c] text-[#008069] dark:text-[#00a884] flex items-center justify-center font-bold shrink-0">
                      {selectedRoom.type === 'group' ? <Users className="h-5 w-5" /> : getInitials(getRoomDisplayTitle(selectedRoom))}
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-sm truncate">{getRoomDisplayTitle(selectedRoom)}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {selectedRoom.description || getRoomSubtitle(selectedRoom)}
                      </p>
                    </div>
                  </div>
                )}

                {selectedRoom.type === 'group' && isSelectedAdmin && (
                  <div className="pt-3 border-t border-slate-100 dark:border-white/10 space-y-2">
                    <p className="text-xs font-medium text-slate-500">Add Member (Tap to add)</p>
                    <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 dark:divide-white/10 rounded-xl border border-slate-200/80 dark:border-white/10">
                      {directoryUsers
                        .filter((u) => !selectedRoom.memberIds.includes(u.uid))
                        .slice(0, 30)
                        .map((u) => (
                          <button
                            key={u.uid}
                            type="button"
                            disabled={modalBusy}
                            onClick={() => void handleAddMemberByUid(u.uid, u.displayName)}
                            className="w-full px-3 py-2 flex items-center justify-between text-xs hover:bg-slate-50 dark:hover:bg-white/5"
                          >
                            <span className="truncate font-medium">{u.displayName}</span>
                            <span className="text-[#00a884] font-semibold">+ Add</span>
                          </button>
                        ))}
                    </div>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-100 dark:border-white/10 space-y-2">
                  <p className="text-xs font-medium text-slate-500">
                    Members ({selectedRoom.memberIds.length})
                  </p>
                  <div className="space-y-1.5 max-h-44 overflow-y-auto">
                    {selectedRoom.memberIds.map((uid) => {
                      const prof = profileCache[uid];
                      const label = uid === user.uid ? `${myDisplayName} (You)` : prof?.displayName || 'Member';
                      const memberIsAdmin = selectedRoom.adminIds.includes(uid);
                      return (
                        <div key={uid} className="flex items-center justify-between gap-2 text-xs py-1">
                          <span className="truncate">
                            {label}
                            {memberIsAdmin && selectedRoom.type === 'group' && (
                              <span className="text-[#00a884]"> · Admin</span>
                            )}
                          </span>
                          {selectedRoom.type === 'group' && isSelectedAdmin && uid !== user.uid && (
                            <button
                              type="button"
                              onClick={() => void handleRemoveMember(uid)}
                              className="text-red-500 hover:underline shrink-0"
                            >
                              Remove
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-white/10 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleMute(selectedRoom.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    {isSelectedMuted ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
                    {isSelectedMuted ? 'Unmute' : 'Mute'}
                  </button>
                  {otherDirectUid && (
                    <button
                      type="button"
                      onClick={() => handleToggleBlockUser(otherDirectUid, getRoomDisplayTitle(selectedRoom))}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400"
                    >
                      <Ban className="h-3.5 w-3.5" />
                      Block
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleLeaveOrDeleteRoom()}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    {selectedRoom.memberIds.length <= 1 ? 'Delete Chat' : 'Leave Chat'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <ChatFloatingViewer item={floatingMedia} onClose={() => setFloatingMedia(null)} />
    </div>
  );
}
