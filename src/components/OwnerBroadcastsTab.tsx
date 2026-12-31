import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { collection, getDocs, limit, query } from 'firebase/firestore';
import {
  Check,
  Edit3,
  ExternalLink,
  Loader2,
  Megaphone,
  MessageCircle,
  Pin,
  PinOff,
  RefreshCw,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  BROADCAST_TAGS,
  CREATOR_PROFILE,
  isValidSafeHref,
  type BroadcastMessage,
  type BroadcastTag,
} from '../types';
import { auth, db, extractFriendlyErrorMessage } from '../lib/firebase';
import { getInitials, type ChatProfile } from '../lib/chatUtils';
import { getBroadcastTimeMs } from './BroadcastsModal';

interface OwnerBroadcastsTabProps {
  broadcasts: BroadcastMessage[];
  broadcastsError?: string;
  onSaveBroadcast: (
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
  onDeleteBroadcast: (item: BroadcastMessage) => Promise<void>;
  onTogglePinBroadcast: (item: BroadcastMessage) => Promise<void>;
  onOpenDirectChat?: (uid: string, displayName: string) => void;
}

const TAG_OPTIONS: BroadcastTag[] = ['update', 'feature', 'prayer', 'urgent'];

function normalizeOptionalLink(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/') || /^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return trimmed;
}

export function OwnerBroadcastsTab({
  broadcasts,
  broadcastsError,
  onSaveBroadcast,
  onDeleteBroadcast,
  onTogglePinBroadcast,
  onOpenDirectChat,
}: OwnerBroadcastsTabProps) {
  const [section, setSection] = useState<'broadcasts' | 'users'>('broadcasts');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [tag, setTag] = useState<BroadcastTag>('update');
  const [actionUrl, setActionUrl] = useState('');
  const [actionLabel, setActionLabel] = useState('');
  const [pinned, setPinned] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Registered App Users Directory (non-PII chatProfiles)
  const [appUsers, setAppUsers] = useState<ChatProfile[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [usersError, setUsersError] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const hasAutoLoadedUsersRef = useRef(false);

  const loadAppUsers = useCallback(async () => {
    setLoadingUsers(true);
    setUsersError('');
    try {
      const snap = await getDocs(query(collection(db, 'chatProfiles'), limit(120)));
      const list = snap.docs
        .map((d) => ({ ...(d.data() as ChatProfile), uid: d.id }))
        .sort((a, b) => (a.displayName || '').localeCompare(b.displayName || '', undefined, { sensitivity: 'base' }));
      setAppUsers(list);
    } catch (err) {
      setUsersError(extractFriendlyErrorMessage(err, 'Could not load app users right now.'));
    } finally {
      setLoadingUsers(false);
    }
  }, []);

  useEffect(() => {
    if (section === 'users' && !hasAutoLoadedUsersRef.current) {
      hasAutoLoadedUsersRef.current = true;
      void loadAppUsers();
    }
  }, [section, loadAppUsers]);

  const filteredUsers = useMemo(() => {
    const term = userSearch.trim().toLowerCase();
    if (!term) return appUsers;
    return appUsers.filter(
      (u) =>
        (u.displayName || '').toLowerCase().includes(term) ||
        (u.statusText || '').toLowerCase().includes(term) ||
        (u.bio || '').toLowerCase().includes(term),
    );
  }, [appUsers, userSearch]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setMessage('');
    setTag('update');
    setActionUrl('');
    setActionLabel('');
    setPinned(false);
    setErrorMsg('');
  };

  const handleEdit = (item: BroadcastMessage) => {
    setSection('broadcasts');
    setEditingId(item.id);
    setTitle(item.title);
    setMessage(item.message);
    setTag(item.tag || 'update');
    setActionUrl(item.actionUrl || '');
    setActionLabel(item.actionLabel || '');
    setPinned(Boolean(item.pinned));
    setErrorMsg('');
    setNoticeMsg('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setNoticeMsg('');

    const cleanTitle = title.trim();
    const cleanMessage = message.trim();
    const cleanUrl = normalizeOptionalLink(actionUrl);
    const cleanLabel = actionLabel.trim();

    if (!cleanTitle) {
      setErrorMsg('Please enter a short headline for your message.');
      return;
    }
    if (!cleanMessage) {
      setErrorMsg('Please write the message you want all app users to read.');
      return;
    }
    if (cleanUrl && !isValidSafeHref(cleanUrl)) {
      setErrorMsg('Link must start with https://, http://, or /');
      return;
    }

    setSaving(true);
    try {
      const isNew = !editingId;
      await onSaveBroadcast(
        {
          id: editingId || `msg_${Date.now()}`,
          title: cleanTitle.slice(0, 120),
          message: cleanMessage.slice(0, 2000),
          tag,
          actionUrl: cleanUrl.slice(0, 300),
          actionLabel: cleanLabel.slice(0, 40),
          pinned,
          authorName: CREATOR_PROFILE.name,
        },
        isNew,
      );
      setNoticeMsg(
        isNew
          ? 'Broadcast sent! It now appears in every user’s Updates bell and in your history below.'
          : 'Update saved for all users.',
      );
      resetForm();
    } catch (err) {
      setErrorMsg(extractFriendlyErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: BroadcastMessage) => {
    setBusyId(item.id);
    setErrorMsg('');
    try {
      await onDeleteBroadcast(item);
      if (editingId === item.id) resetForm();
      setNoticeMsg('Broadcast removed.');
    } catch (err) {
      setErrorMsg(extractFriendlyErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handlePin = async (item: BroadcastMessage) => {
    setBusyId(item.id);
    setErrorMsg('');
    try {
      await onTogglePinBroadcast(item);
    } catch (err) {
      setErrorMsg(extractFriendlyErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const myUid = auth.currentUser?.uid;

  return (
    <div className="space-y-5">
      {/* Sub-navigation: Broadcasts vs App Users */}
      <div className="inline-flex items-center gap-1 p-1 rounded-2xl bg-slate-200/70 dark:bg-slate-800/80">
        <button
          type="button"
          onClick={() => setSection('broadcasts')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition-all ${
            section === 'broadcasts'
              ? 'bg-white dark:bg-[#1a1d24] text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          <Megaphone className="h-3.5 w-3.5" />
          Broadcasts ({broadcasts.length})
        </button>
        <button
          type="button"
          onClick={() => setSection('users')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold transition-all ${
            section === 'users'
              ? 'bg-white dark:bg-[#1a1d24] text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          App Users {appUsers.length > 0 ? `(${appUsers.length})` : ''}
        </button>
      </div>

      {section === 'users' ? (
        <div className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-sm">
                <Users className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-display text-base sm:text-lg font-bold">
                  All App Users
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Tap any member to open a private one-on-one chat instantly — no email typing needed.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void loadAppUsers()}
              disabled={loadingUsers}
              className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 dark:bg-slate-800 px-3.5 py-2 text-xs font-semibold hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingUsers ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>

          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search users by name or status..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent pl-10 pr-3.5 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none"
            />
          </div>

          {usersError && (
            <div className="rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-4 py-2.5 text-xs text-red-700 dark:text-red-300">
              {usersError}
            </div>
          )}

          {loadingUsers ? (
            <div className="py-10 flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
              Loading registered users…
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500">
              {userSearch
                ? 'No users match your search.'
                : 'No users listed yet. Existing members will appear here automatically once they open the updated app while signed in and verified.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
              {filteredUsers.map((member) => {
                const isMe = member.uid === myUid;
                return (
                  <div
                    key={member.uid}
                    className="flex items-center gap-3 px-4 py-3 hover:bg-slate-50 dark:hover:bg-white/[0.02] transition-colors"
                  >
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-emerald-500/20 to-teal-500/20 text-emerald-700 dark:text-emerald-300 font-bold text-xs shrink-0">
                      {getInitials(member.displayName || 'Friend')}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold truncate">
                        {member.displayName || 'Friend'}
                        {isMe && (
                          <span className="ml-1.5 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                            (You)
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                        {member.statusText || member.bio || 'Righteous Living member'}
                      </p>
                    </div>
                    {!isMe && onOpenDirectChat && (
                      <button
                        type="button"
                        onClick={() => onOpenDirectChat(member.uid, member.displayName || 'Friend')}
                        className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-1.5 text-xs font-semibold shrink-0 transition-colors"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        Message
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Composer Card */}
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 via-purple-500 to-rose-500 text-white shadow-sm">
                  <Megaphone className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-base sm:text-lg font-bold">
                    {editingId ? 'Edit Broadcast Message' : 'Message All App Users'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Appears instantly in every user’s Updates bell (and notifies them if allowed).
                  </p>
                </div>
              </div>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs font-medium hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
                >
                  <X className="h-3.5 w-3.5" />
                  Cancel Edit
                </button>
              )}
            </div>

            {noticeMsg && (
              <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 px-4 py-2.5 text-xs text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                <Check className="h-4 w-4 shrink-0" />
                <span>{noticeMsg}</span>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-4 py-2.5 text-xs text-red-700 dark:text-red-300 break-words">
                {errorMsg}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5 sm:col-span-2">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Headline *
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., New Update Available — Floating Video Window!"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Tag
                </label>
                <div className="flex flex-wrap gap-2">
                  {TAG_OPTIONS.map((t) => {
                    const meta = BROADCAST_TAGS[t];
                    const active = tag === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setTag(t)}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold border transition-all ${
                          active
                            ? `${meta.badgeClass} border-current shadow-sm`
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span className={`h-2 w-2 rounded-full ${meta.dotClass}`} />
                        {meta.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Message to all users *
                </label>
                <textarea
                  rows={4}
                  maxLength={2000}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Write news, updates, encouragement, or prayer notes. Any Bible reference like John 3:16 becomes a clickable link automatically."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none resize-y"
                />
                <p className="text-[11px] text-slate-400 text-right tabular-nums">
                  {message.length} / 2000
                </p>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Optional Button Link
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={actionUrl}
                  onChange={(e) => setActionUrl(e.target.value)}
                  placeholder="https://... (optional)"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Optional Button Label
                </label>
                <input
                  type="text"
                  maxLength={40}
                  value={actionLabel}
                  onChange={(e) => setActionLabel(e.target.value)}
                  placeholder="e.g., Download Update"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3.5 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
              <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={pinned}
                  onChange={(e) => setPinned(e.target.checked)}
                  className="h-4 w-4 rounded accent-[var(--accent)]"
                />
                <Pin className="h-3.5 w-3.5 text-amber-500" />
                Pin message at top for all users
              </label>

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-indigo-600 via-purple-600 to-rose-500 px-6 py-2.5 text-sm font-semibold text-white shadow-md hover:opacity-95 disabled:opacity-50 transition-opacity"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Megaphone className="h-4 w-4" />}
                {saving ? 'Sending…' : editingId ? 'Save Changes' : 'Send to All Users'}
              </button>
            </div>
          </form>

          {/* Sent Broadcasts List */}
          <div className="space-y-3">
            <h3 className="font-display text-sm font-semibold text-slate-600 dark:text-slate-300 px-1">
              Published Broadcasts ({broadcasts.length})
            </h3>
            {broadcastsError && (
              <div className="rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 px-4 py-2.5 text-xs text-red-700 dark:text-red-300 break-words">
                Could not load broadcasts: {broadcastsError}
              </div>
            )}
            {broadcasts.length === 0 ? (
              <div className="rounded-3xl bg-white dark:bg-[#1a1d24] border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-xs text-slate-500">
                No announcements sent yet. Write your first update above and tap <strong>Send to All Users</strong>.
              </div>
            ) : (
              <div className="space-y-3">
                {broadcasts.map((item) => {
                  const meta = BROADCAST_TAGS[item.tag] || BROADCAST_TAGS.update;
                  const ms = getBroadcastTimeMs(item);
                  const dateStr = ms
                    ? new Date(ms).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                        hour: 'numeric',
                        minute: '2-digit',
                      })
                    : 'Just now';

                  return (
                    <div
                      key={item.id}
                      className="rounded-2xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 p-4 space-y-2"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${meta.badgeClass}`}>
                              <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
                              {meta.label}
                            </span>
                            {item.pinned && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                                <Pin className="h-3 w-3" />
                                Pinned
                              </span>
                            )}
                            <span className="text-[11px] text-slate-400 tabular-nums">{dateStr}</span>
                          </div>
                          <h4 className="font-display text-sm font-bold">{item.title}</h4>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => void handlePin(item)}
                            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-amber-600 transition-colors disabled:opacity-40"
                            title={item.pinned ? 'Unpin' : 'Pin to top'}
                          >
                            {item.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleEdit(item)}
                            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-[var(--accent)] transition-colors"
                            title="Edit broadcast"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => void handleDelete(item)}
                            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-red-50 dark:hover:bg-red-950/40 text-slate-500 hover:text-red-600 transition-colors disabled:opacity-40"
                            title="Delete broadcast"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 whitespace-pre-wrap break-words">
                        {item.message}
                      </p>
                      {item.actionUrl && isValidSafeHref(item.actionUrl) && (
                        <a
                          href={item.actionUrl}
                          target={item.actionUrl.startsWith('http') ? '_blank' : undefined}
                          rel={item.actionUrl.startsWith('http') ? 'noopener noreferrer' : undefined}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)] hover:underline"
                        >
                          {item.actionLabel || item.actionUrl}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
