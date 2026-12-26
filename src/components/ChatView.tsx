import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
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
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  Info,
  Loader2,
  LogOut,
  MessageCircle,
  Mic,
  Pause,
  Play,
  Plus,
  Reply,
  Search,
  Send,
  Settings,
  Square,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  db,
  resendVerificationEmail,
} from '../lib/firebase';
import { formatTime } from '../types';
import {
  blobToDataUrl,
  buildDirectChatId,
  formatChatTimestamp,
  getBubbleClasses,
  getInitials,
  getTimestampMs,
  hashEmailForDirectory,
  loadChatSettings,
  MAX_VOICE_DATA_CHARS,
  MAX_VOICE_SECONDS,
  pickSupportedAudioMime,
  saveChatSettings,
  type ChatBubbleTone,
  type ChatMessage,
  type ChatProfile,
  type ChatRoom,
  type LocalChatSettings,
} from '../lib/chatUtils';
import { AuthPanel } from './AuthPanel';
import { parseBibleRefSegments, type BibleRefTarget } from '../lib/bibleRefParser';

interface ChatViewProps {
  authReady?: boolean;
  user: User | null;
  emailVerified: boolean;
  onGoogleSignIn: () => Promise<void> | void;
  onRefreshUser: () => Promise<void>;
  onNotice: (msg: string) => void;
  onOpenBibleRef?: (target: BibleRefTarget) => void;
}

function VoiceNoteBubble({
  src,
  durationSec,
  isMine,
}: {
  src: string;
  durationSec?: number;
  isMine: boolean;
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
    <div className="flex items-center gap-2.5 min-w-[200px] sm:min-w-[230px] py-0.5">
      <audio ref={audioRef} src={src} preload="metadata" />
      <button
        type="button"
        onClick={toggle}
        className={`flex h-9 w-9 items-center justify-center rounded-full shrink-0 transition-transform active:scale-95 ${
          isMine
            ? 'bg-white/20 hover:bg-white/30 text-white'
            : 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] hover:opacity-90'
        }`}
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
      >
        {playing ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current ml-0.5" />}
      </button>
      <div className="flex-1 min-w-0 space-y-1">
        <div
          className={`h-1.5 w-full rounded-full overflow-hidden ${
            isMine ? 'bg-white/25' : 'bg-slate-200 dark:bg-slate-700'
          }`}
        >
          <div
            className={`h-full rounded-full transition-[width] duration-100 ${
              isMine ? 'bg-white' : 'bg-[var(--accent)]'
            }`}
            style={{ width: `${progress}%` }}
          />
        </div>
        <div className={`flex items-center justify-between text-[10px] tabular-nums ${isMine ? 'text-white/80' : 'text-slate-500 dark:text-slate-400'}`}>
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
}: ChatViewProps) {
  const [rooms, setRooms] = useState<ChatRoom[]>([]);
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [profileCache, setProfileCache] = useState<Record<string, ChatProfile>>({});
  const [myProfile, setMyProfile] = useState<ChatProfile | null>(null);
  const [loadingRooms, setLoadingRooms] = useState(true);
  const [chatError, setChatError] = useState('');
  const [verifyBusy, setVerifyBusy] = useState(false);

  const [roomSearch, setRoomSearch] = useState('');
  const [draftText, setDraftText] = useState('');
  const [sending, setSending] = useState(false);
  const [replyTarget, setReplyTarget] = useState<ChatMessage | null>(null);

  // Panels: new direct, new group, settings, room info
  const [modal, setModal] = useState<'none' | 'new_direct' | 'new_group' | 'settings' | 'info'>('none');

  // New direct chat form
  const [directEmail, setDirectEmail] = useState('');
  const [modalBusy, setModalBusy] = useState(false);
  const [modalError, setModalError] = useState('');

  // New group chat form
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [groupEmails, setGroupEmails] = useState('');

  // Room info edits
  const [editRoomName, setEditRoomName] = useState('');
  const [editRoomDesc, setEditRoomDesc] = useState('');
  const [addMemberEmail, setAddMemberEmail] = useState('');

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
  const selectedRoom = useMemo(
    () => rooms.find((r) => r.id === selectedRoomId) || null,
    [rooms, selectedRoomId],
  );

  const isVerified = Boolean(user && (emailVerified || user.emailVerified));

  const updateChatPrefs = (patch: Partial<LocalChatSettings>) => {
    setChatPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveChatSettings(next);
      return next;
    });
  };

  // Register/load current user's chat profile & email-hash directory entry (PII-safe)
  useEffect(() => {
    if (!user) return;
    let active = true;
    const syncProfile = async () => {
      try {
        const snap = await getDoc(doc(db, 'chatProfiles', user.uid));
        if (snap.exists() && active) {
          const data = snap.data() as ChatProfile;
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

  // Subscribe to rooms where current user is a member (bounded to 40 rooms)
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
      limit(40),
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

  // Lazy-fetch member display profiles for active/listed rooms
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
            if (s.exists()) additions[uid] = s.data() as ChatProfile;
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

  // Subscribe to messages for selected room (bounded to latest 60)
  useEffect(() => {
    if (!user || !selectedRoomId) {
      setMessages([]);
      return;
    }
    const q = query(
      collection(db, 'chats', selectedRoomId, 'messages'),
      orderBy('createdAt', 'desc'),
      limit(60),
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

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, selectedRoomId]);

  // Clean up microphone if unmounting during recording
  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      recordStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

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
      return (otherUid && profileCache[otherUid]?.statusText) || 'Direct fellowship';
    },
    [profileCache, user?.uid],
  );

  const filteredRooms = useMemo(() => {
    const term = roomSearch.trim().toLowerCase();
    if (!term) return rooms;
    return rooms.filter((r) => {
      const title = getRoomDisplayTitle(r).toLowerCase();
      return title.includes(term) || (r.lastMessageText || '').toLowerCase().includes(term);
    });
  }, [rooms, roomSearch, getRoomDisplayTitle]);

  const myDisplayName = (myProfile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'Friend').slice(0, 60);

  const ensureVerifiedBeforeWrite = (): boolean => {
    if (!user) return false;
    if (!isVerified) {
      setChatError('Please verify your email address once before sending messages or creating chats.');
      return false;
    }
    return true;
  };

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
      onNotice('Chat profile updated.');
      setModal('none');
    } catch {
      setModalError('Could not save profile right now. Please try again.');
    } finally {
      setModalBusy(false);
    }
  };

  const handleCreateDirectChat = async () => {
    if (!user || !ensureVerifiedBeforeWrite()) return;
    const email = directEmail.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      setModalError('Enter a valid email address of someone who signed in to Righteous Living.');
      return;
    }
    if (user.email && email === user.email.trim().toLowerCase()) {
      setModalError('That is your own email. Enter a friend’s email address.');
      return;
    }
    setModalBusy(true);
    setModalError('');
    try {
      const hash = await hashEmailForDirectory(email);
      const dirSnap = await getDoc(doc(db, 'chatDirectory', hash));
      if (!dirSnap.exists()) {
        setModalError('No verified chat member found with that email yet. Ask them to sign in and open Chat once.');
        setModalBusy(false);
        return;
      }
      const target = dirSnap.data() as { uid: string; displayName: string };
      const roomId = buildDirectChatId(user.uid, target.uid);
      const existingSnap = await getDoc(doc(db, 'chats', roomId));
      if (!existingSnap.exists()) {
        await setDoc(doc(db, 'chats', roomId), {
          id: roomId,
          type: 'direct',
          name: `${myDisplayName} & ${target.displayName}`.slice(0, 80),
          description: '',
          memberIds: [user.uid, target.uid],
          adminIds: [user.uid, target.uid],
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
        [target.uid]: prev[target.uid] || { uid: target.uid, displayName: target.displayName },
      }));
      setSelectedRoomId(roomId);
      setDirectEmail('');
      setModal('none');
      onNotice(`Opened chat with ${target.displayName}.`);
    } catch {
      setModalError('Could not start that chat. Please check your connection and try again.');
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
      const emailList = groupEmails
        .split(/[\n,;]+/)
        .map((s) => s.trim().toLowerCase())
        .filter((s) => s.includes('@'));

      const memberSet = new Set<string>([user.uid]);
      const notFound: string[] = [];

      for (const em of emailList.slice(0, 48)) {
        const hash = await hashEmailForDirectory(em);
        const snap = await getDoc(doc(db, 'chatDirectory', hash));
        if (snap.exists()) {
          const data = snap.data() as { uid: string; displayName: string };
          memberSet.add(data.uid);
          setProfileCache((prev) => ({
            ...prev,
            [data.uid]: prev[data.uid] || { uid: data.uid, displayName: data.displayName },
          }));
        } else {
          notFound.push(em);
        }
      }

      const roomId = `grp_${Date.now()}`;
      await setDoc(doc(db, 'chats', roomId), {
        id: roomId,
        type: 'group',
        name,
        description: groupDesc.trim().slice(0, 240),
        memberIds: Array.from(memberSet),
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
      setGroupEmails('');
      setModal('none');
      if (notFound.length > 0) {
        onNotice(`Group created. Not yet in Chat: ${notFound.slice(0, 2).join(', ')}.`);
      } else {
        onNotice(`Created group "${name}".`);
      }
    } catch {
      setModalError('Could not create the group right now.');
    } finally {
      setModalBusy(false);
    }
  };

  const sendMessageRecord = async (payload: {
    type: 'text' | 'voice';
    text: string;
    voiceData?: string;
    voiceMime?: string;
    voiceDurationSec?: number;
  }) => {
    if (!user || !selectedRoom || !ensureVerifiedBeforeWrite()) return;
    setSending(true);
    setChatError('');
    try {
      const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const batch = writeBatch(db);
      const msgRef = doc(db, 'chats', selectedRoom.id, 'messages', msgId);
      const roomRef = doc(db, 'chats', selectedRoom.id);

      const messageDoc: Record<string, unknown> = {
        id: msgId,
        chatId: selectedRoom.id,
        senderId: user.uid,
        senderName: myDisplayName,
        type: payload.type,
        text: payload.text.slice(0, 2000),
        createdAt: serverTimestamp(),
      };
      if (payload.voiceData) messageDoc.voiceData = payload.voiceData;
      if (payload.voiceMime) messageDoc.voiceMime = payload.voiceMime.slice(0, 80);
      if (typeof payload.voiceDurationSec === 'number') {
        messageDoc.voiceDurationSec = Math.max(0, Math.min(120, Math.round(payload.voiceDurationSec)));
      }
      if (replyTarget) {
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

      setDraftText('');
      setReplyTarget(null);
    } catch {
      setChatError('Message could not be sent. Verify your email and check your connection.');
    } finally {
      setSending(false);
    }
  };

  const handleSendText = async () => {
    const clean = draftText.trim();
    if (!clean || sending) return;
    await sendMessageRecord({ type: 'text', text: clean });
  };

  const handleStartVoiceRecording = async () => {
    if (!user || !selectedRoom || !ensureVerifiedBeforeWrite()) return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setChatError('Voice recording is not supported on this device browser.');
      return;
    }
    setChatError('');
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
    } catch {
      setChatError('Microphone permission denied. Allow microphone access to send voice notes.');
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

  const handleAddMemberToGroup = async () => {
    if (!user || !selectedRoom || !selectedRoom.adminIds.includes(user.uid)) return;
    const em = addMemberEmail.trim().toLowerCase();
    if (!em.includes('@')) {
      setModalError('Enter a valid email address.');
      return;
    }
    if (selectedRoom.memberIds.length >= 50) {
      setModalError('Groups support up to 50 members on the free tier.');
      return;
    }
    setModalBusy(true);
    setModalError('');
    try {
      const hash = await hashEmailForDirectory(em);
      const snap = await getDoc(doc(db, 'chatDirectory', hash));
      if (!snap.exists()) {
        setModalError('No verified member found for that email yet.');
        setModalBusy(false);
        return;
      }
      const data = snap.data() as { uid: string; displayName: string };
      if (selectedRoom.memberIds.includes(data.uid)) {
        setModalError(`${data.displayName} is already in this group.`);
        setModalBusy(false);
        return;
      }
      await updateDoc(doc(db, 'chats', selectedRoom.id), {
        memberIds: [...selectedRoom.memberIds, data.uid],
        updatedAt: serverTimestamp(),
      });
      setProfileCache((prev) => ({
        ...prev,
        [data.uid]: prev[data.uid] || { uid: data.uid, displayName: data.displayName },
      }));
      setAddMemberEmail('');
      onNotice(`Added ${data.displayName} to the group.`);
    } catch {
      setModalError('Could not add that member.');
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
        <Loader2 className="h-7 w-7 animate-spin text-[var(--accent)]" />
        <p className="text-sm text-slate-600 dark:text-slate-400">Restoring your session…</p>
      </div>
    );
  }

  // Signed-out gentle gate
  if (!user) {
    return (
      <div className="max-w-md mx-auto py-8 sm:py-12 px-2 space-y-6">
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]">
            <MessageCircle className="h-7 w-7" />
          </div>
          <h1 className="font-display text-2xl font-semibold tracking-tight">
            Fellowship Chat
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Sign in to enjoy free one-on-one and group messaging with short voice notes inside Righteous Living.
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

  return (
    <div className="space-y-4 pb-6">
      {/* Verification Banner (only if email not yet verified) */}
      {!isVerified && (
        <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/80 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
          <span>
            Verify your email (<strong>{user.email}</strong>) once to send messages, voice notes, and create groups.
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
          <button type="button" onClick={() => setChatError('')} className="p-0.5">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main Split Chat Shell */}
      <div className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200/80 dark:border-slate-800/80 overflow-hidden shadow-sm grid grid-cols-1 md:grid-cols-12 h-[calc(100vh-12rem)] min-h-[520px] max-h-[780px]">
        {/* Left Pane: Conversation List */}
        <aside
          className={`md:col-span-4 border-r border-slate-200/80 dark:border-slate-800/80 flex flex-col min-h-0 ${
            selectedRoom ? 'hidden md:flex' : 'flex'
          }`}
        >
          {/* List Header */}
          <div className="px-4 py-3.5 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2 bg-slate-50/60 dark:bg-[#15181e]">
            <div className="min-w-0">
              <h1 className="font-display text-base font-semibold truncate">Fellowship Chat</h1>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {myDisplayName} · {rooms.length} {rooms.length === 1 ? 'chat' : 'chats'}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setModalError('');
                  setModal('new_direct');
                }}
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors"
                title="New direct chat"
                aria-label="New direct chat"
              >
                <UserPlus className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setModalError('');
                  setModal('new_group');
                }}
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors"
                title="New group chat"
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
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 transition-colors"
                title="Chat settings"
                aria-label="Chat settings"
              >
                <Settings className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Search */}
          <div className="p-3 border-b border-slate-100 dark:border-slate-800/70">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={roomSearch}
                onChange={(e) => setRoomSearch(e.target.value)}
                placeholder="Search chats..."
                className="w-full rounded-xl bg-slate-100 dark:bg-slate-800/70 pl-9 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40"
              />
            </div>
          </div>

          {/* Rooms Scroll */}
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/60">
            {loadingRooms ? (
              <div className="p-6 text-center text-xs text-slate-500">Loading conversations...</div>
            ) : filteredRooms.length === 0 ? (
              <div className="p-6 text-center space-y-3">
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  {roomSearch
                    ? 'No conversations match your search.'
                    : 'No conversations yet. Start a one-on-one chat by email or create a fellowship group.'}
                </p>
                {!roomSearch && (
                  <div className="flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setModalError('');
                        setModal('new_direct');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] px-3.5 py-1.5 text-xs font-medium"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      New Chat
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setModalError('');
                        setModal('new_group');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 px-3.5 py-1.5 text-xs font-medium"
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
                return (
                  <button
                    key={room.id}
                    type="button"
                    onClick={() => {
                      setSelectedRoomId(room.id);
                      setReplyTarget(null);
                    }}
                    className={`w-full px-4 py-3 flex items-center gap-3 text-left transition-colors ${
                      active
                        ? 'bg-[var(--accent-soft)]/70 dark:bg-[var(--accent-soft)]'
                        : 'hover:bg-slate-50 dark:hover:bg-white/[0.03]'
                    }`}
                  >
                    <div
                      className={`h-10 w-10 rounded-2xl flex items-center justify-center text-xs font-semibold shrink-0 ${
                        room.type === 'group'
                          ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                          : 'bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-100'
                      }`}
                    >
                      {room.type === 'group' ? <Users className="h-4 w-4" /> : getInitials(title)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-medium truncate flex items-center gap-1.5">
                          <span className="truncate">{title}</span>
                          {muted && <BellOff className="h-3 w-3 text-slate-400 shrink-0" />}
                        </span>
                        <span className="text-[10px] text-slate-400 tabular-nums shrink-0">
                          {formatChatTimestamp(room.lastMessageAt)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                        {room.lastMessageText || 'No messages yet'}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Pane: Active Thread */}
        <section
          className={`md:col-span-8 flex flex-col min-h-0 bg-[#f5f8fc] dark:bg-[#13161c] ${
            selectedRoom ? 'flex' : 'hidden md:flex'
          }`}
        >
          {!selectedRoom ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3">
              <div className="h-14 w-14 rounded-3xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
                <MessageCircle className="h-7 w-7" />
              </div>
              <h2 className="font-display text-lg font-semibold">Righteous Living Fellowship</h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-sm leading-relaxed">
                Select a conversation or start a new one-on-one or group chat with text messages and short voice notes.
              </p>
              <p className="text-[11px] text-slate-400">
                100% free tier · Built directly on your existing Firebase database
              </p>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/90 dark:bg-[#1a1d24]/95 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedRoomId(null)}
                    className="md:hidden flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                    aria-label="Back to chats"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <div className="h-9 w-9 rounded-xl bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] flex items-center justify-center text-xs font-semibold shrink-0">
                    {selectedRoom.type === 'group' ? (
                      <Users className="h-4 w-4" />
                    ) : (
                      getInitials(getRoomDisplayTitle(selectedRoom))
                    )}
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold truncate">{getRoomDisplayTitle(selectedRoom)}</h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {getRoomSubtitle(selectedRoom)}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleToggleMute(selectedRoom.id)}
                    className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 transition-colors"
                    title={isSelectedMuted ? 'Unmute chat' : 'Mute chat'}
                    aria-label={isSelectedMuted ? 'Unmute chat' : 'Mute chat'}
                  >
                    {isSelectedMuted ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditRoomName(selectedRoom.name);
                      setEditRoomDesc(selectedRoom.description || '');
                      setAddMemberEmail('');
                      setModalError('');
                      setModal('info');
                    }}
                    className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 transition-colors"
                    title="Chat & group info"
                    aria-label="Chat and group info"
                  >
                    <Info className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Messages Feed */}
              <div className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-2.5">
                {messages.length === 0 ? (
                  <div className="h-full flex items-center justify-center text-xs text-slate-400 text-center">
                    Say hello or send a short voice note to begin.
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isMine = msg.senderId === user.uid;
                    const canDelete = isMine || isSelectedAdmin;
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'} group`}
                      >
                        <div className={`max-w-[85%] sm:max-w-[72%] rounded-2xl px-3.5 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.05)] ${getBubbleClasses(chatPrefs.bubbleTone, isMine)}`}>
                          {selectedRoom.type === 'group' && !isMine && (
                            <p className="text-[11px] font-semibold text-[var(--accent)] mb-0.5">
                              {msg.senderName}
                            </p>
                          )}
                          {msg.replyToText && (
                            <div
                              className={`mb-1.5 rounded-lg px-2.5 py-1 text-[11px] ${
                                isMine ? 'bg-white/15 text-white/90' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              <span className="font-semibold">{msg.replyToSender || 'Reply'}: </span>
                              <span className="opacity-85">{msg.replyToText}</span>
                            </div>
                          )}
                          {msg.type === 'voice' && msg.voiceData ? (
                            <VoiceNoteBubble
                              src={msg.voiceData}
                              durationSec={msg.voiceDurationSec}
                              isMine={isMine}
                            />
                          ) : (
                            <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                              {onOpenBibleRef
                                ? parseBibleRefSegments(msg.text || '').map((seg, si) =>
                                    seg.kind === 'ref' && seg.target ? (
                                      <button
                                        key={si}
                                        type="button"
                                        onClick={() => onOpenBibleRef(seg.target!)}
                                        className={`inline font-medium underline underline-offset-2 transition-opacity ${
                                          isMine
                                            ? 'decoration-white/80 text-white hover:opacity-80'
                                            : 'decoration-[var(--accent)]/70 text-[var(--accent)] hover:opacity-75'
                                        }`}
                                        title={`Open ${seg.target.bookName} ${seg.target.chapter}${
                                          seg.target.verseStart ? `:${seg.target.verseStart}` : ''
                                        } in Bible`}
                                      >
                                        {seg.text}
                                      </button>
                                    ) : (
                                      <span key={si}>{seg.text}</span>
                                    ),
                                  )
                                : msg.text}
                            </p>
                          )}
                          <div className={`mt-1 flex items-center justify-end gap-2 text-[10px] tabular-nums ${isMine ? 'text-white/75' : 'text-slate-400'}`}>
                            <span>{formatChatTimestamp(msg.createdAt)}</span>
                            <button
                              type="button"
                              onClick={() => setReplyTarget(msg)}
                              className="opacity-70 hover:opacity-100 transition-opacity"
                              aria-label="Reply"
                            >
                              <Reply className="h-3 w-3" />
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteMessage(msg)}
                                className="opacity-70 hover:opacity-100 transition-opacity"
                                aria-label="Delete message"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Reply Preview */}
              {replyTarget && (
                <div className="px-4 py-2 bg-white/90 dark:bg-[#1c212b] border-t border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 truncate text-slate-600 dark:text-slate-300">
                    Replying to <strong>{replyTarget.senderName}</strong>: {replyTarget.type === 'voice' ? 'Voice note' : replyTarget.text}
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTarget(null)}
                    className="p-1 text-slate-400 hover:text-slate-600"
                    aria-label="Cancel reply"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Composer */}
              <div className="px-3 py-2.5 border-t border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-[#1a1d24] flex items-end gap-2">
                {recording ? (
                  <div className="flex-1 flex items-center justify-between gap-3 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-3.5 py-2">
                    <div className="flex items-center gap-2 text-xs text-red-700 dark:text-red-300 font-medium tabular-nums">
                      <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
                      Recording voice note · {formatTime(recordSec)} / {formatTime(MAX_VOICE_SECONDS)}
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
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] px-3 py-1 text-xs font-medium"
                      >
                        <Square className="h-3 w-3 fill-current" />
                        Send
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <textarea
                      rows={1}
                      maxLength={2000}
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      onKeyDown={(e) => {
                        if (chatPrefs.enterToSend && e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void handleSendText();
                        }
                      }}
                      placeholder="Write a gracious message..."
                      className="flex-1 resize-none rounded-2xl bg-slate-100 dark:bg-slate-800/80 px-4 py-2.5 text-sm max-h-28 focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/40"
                    />
                    {draftText.trim() ? (
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() => void handleSendText()}
                        className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-50 shrink-0 transition-colors"
                        aria-label="Send message"
                      >
                        <Send className="h-4 w-4" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={sending}
                        onClick={() => void handleStartVoiceRecording()}
                        className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] hover:opacity-90 shrink-0 transition-opacity"
                        title="Record short voice note (up to 45s)"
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

      {/* Modal Overlay for New Chat / Group / Settings / Room Info */}
      {modal !== 'none' && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 shadow-2xl p-5 sm:p-6 space-y-4 max-h-[88vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-lg font-semibold">
                {modal === 'new_direct' && 'New Direct Chat'}
                {modal === 'new_group' && 'New Fellowship Group'}
                {modal === 'settings' && 'Chat Settings'}
                {modal === 'info' && (selectedRoom?.type === 'group' ? 'Group Info' : 'Conversation Info')}
              </h3>
              <button
                type="button"
                onClick={() => setModal('none')}
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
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

            {/* New Direct Chat */}
            {modal === 'new_direct' && (
              <div className="space-y-4">
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Enter the email address of a verified friend who has opened Chat inside Righteous Living. Emails are matched privately using a secure hash.
                </p>
                <input
                  type="email"
                  value={directEmail}
                  onChange={(e) => setDirectEmail(e.target.value)}
                  placeholder="friend@example.com"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={modalBusy}
                  onClick={() => void handleCreateDirectChat()}
                  className="w-full rounded-full bg-[var(--accent)] text-[var(--accent-fg)] py-2.5 text-sm font-medium disabled:opacity-50"
                >
                  {modalBusy ? 'Looking up...' : 'Start Conversation'}
                </button>
              </div>
            )}

            {/* New Group Chat */}
            {modal === 'new_group' && (
              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Group Name *</label>
                  <input
                    type="text"
                    maxLength={80}
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                    placeholder="e.g. Morning Prayer Circle"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Description (optional)</label>
                  <input
                    type="text"
                    maxLength={240}
                    value={groupDesc}
                    onChange={(e) => setGroupDesc(e.target.value)}
                    placeholder="Daily scripture & encouragement"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">
                    Invite Members by Email (optional, comma or line separated)
                  </label>
                  <textarea
                    rows={3}
                    value={groupEmails}
                    onChange={(e) => setGroupEmails(e.target.value)}
                    placeholder="friend1@example.com, friend2@example.com"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  disabled={modalBusy}
                  onClick={() => void handleCreateGroupChat()}
                  className="w-full rounded-full bg-[var(--accent)] text-[var(--accent-fg)] py-2.5 text-sm font-medium disabled:opacity-50"
                >
                  {modalBusy ? 'Creating group...' : 'Create Group'}
                </button>
              </div>
            )}

            {/* Chat Settings */}
            {modal === 'settings' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Display Name</label>
                  <input
                    type="text"
                    maxLength={60}
                    value={editDisplayName}
                    onChange={(e) => setEditDisplayName(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Status Line</label>
                  <input
                    type="text"
                    maxLength={120}
                    value={editStatusText}
                    onChange={(e) => setEditStatusText(e.target.value)}
                    placeholder="Walking with Jesus · Aluta Continua"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-500 mb-1">Short Bio</label>
                  <textarea
                    rows={2}
                    maxLength={240}
                    value={editBio}
                    onChange={(e) => setEditBio(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2 text-sm focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <div>
                  <p className="text-xs font-medium text-slate-500 mb-2">Message Bubble Tone</p>
                  <div className="grid grid-cols-4 gap-2">
                    {([
                      { id: 'default', label: 'Theme', swatch: 'var(--accent)' },
                      { id: 'sage', label: 'Sage', swatch: '#047857' },
                      { id: 'sky', label: 'Sky', swatch: '#0369a1' },
                      { id: 'gold', label: 'Gold', swatch: '#b45309' },
                    ] as { id: ChatBubbleTone; label: string; swatch: string }[]).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateChatPrefs({ bubbleTone: opt.id })}
                        className={`rounded-xl border px-2 py-2 flex flex-col items-center gap-1 text-[11px] font-medium ${
                          chatPrefs.bubbleTone === opt.id
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        <span className="h-4 w-4 rounded-full flex items-center justify-center" style={{ background: opt.swatch }}>
                          {chatPrefs.bubbleTone === opt.id && <Check className="h-2.5 w-2.5 text-white" />}
                        </span>
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="flex items-center justify-between gap-3 text-xs cursor-pointer pt-1">
                  <span>Press Enter to send messages</span>
                  <input
                    type="checkbox"
                    checked={chatPrefs.enterToSend}
                    onChange={(e) => updateChatPrefs({ enterToSend: e.target.checked })}
                    className="h-4 w-4 rounded accent-[var(--accent)]"
                  />
                </label>
                <button
                  type="button"
                  disabled={modalBusy}
                  onClick={() => void handleSaveProfileSettings()}
                  className="w-full rounded-full bg-[var(--accent)] text-[var(--accent-fg)] py-2.5 text-sm font-medium disabled:opacity-50"
                >
                  {modalBusy ? 'Saving...' : 'Save Profile & Settings'}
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
                      className="rounded-full bg-[var(--accent)] text-[var(--accent-fg)] px-4 py-1.5 text-xs font-medium"
                    >
                      Update Details
                    </button>
                  </div>
                ) : (
                  <div>
                    <p className="font-semibold text-sm">{getRoomDisplayTitle(selectedRoom)}</p>
                    {selectedRoom.description && (
                      <p className="text-xs text-slate-500 mt-1">{selectedRoom.description}</p>
                    )}
                  </div>
                )}

                {selectedRoom.type === 'group' && isSelectedAdmin && (
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    <p className="text-xs font-medium text-slate-500">Add Member by Email</p>
                    <div className="flex gap-2">
                      <input
                        type="email"
                        value={addMemberEmail}
                        onChange={(e) => setAddMemberEmail(e.target.value)}
                        placeholder="member@example.com"
                        className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                      />
                      <button
                        type="button"
                        disabled={modalBusy}
                        onClick={() => void handleAddMemberToGroup()}
                        className="rounded-full bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] px-4 py-2 text-xs font-medium shrink-0"
                      >
                        Add
                      </button>
                    </div>
                  </div>
                )}

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <p className="text-xs font-medium text-slate-500">
                    Members ({selectedRoom.memberIds.length})
                  </p>
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {selectedRoom.memberIds.map((uid) => {
                      const prof = profileCache[uid];
                      const label = uid === user.uid ? `${myDisplayName} (You)` : prof?.displayName || 'Member';
                      const memberIsAdmin = selectedRoom.adminIds.includes(uid);
                      return (
                        <div key={uid} className="flex items-center justify-between gap-2 text-xs py-1">
                          <span className="truncate">
                            {label}
                            {memberIsAdmin && selectedRoom.type === 'group' && (
                              <span className="text-[var(--accent)]"> · Admin</span>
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

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleMute(selectedRoom.id)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300"
                  >
                    {isSelectedMuted ? <Bell className="h-3.5 w-3.5" /> : <BellOff className="h-3.5 w-3.5" />}
                    {isSelectedMuted ? 'Unmute' : 'Mute'}
                  </button>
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
    </div>
  );
}
