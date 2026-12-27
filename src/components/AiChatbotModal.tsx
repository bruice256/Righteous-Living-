import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  X,
  Send,
  Square,
  Plus,
  Trash2,
  SlidersHorizontal,
  Copy,
  Check,
  Sparkles,
  MessageSquare,
  Menu,
} from 'lucide-react';

interface ChatMsg {
  id: string;
  role: 'user' | 'model';
  text: string;
  createdAt: number;
}

interface ChatSession {
  id: string;
  title: string;
  messages: ChatMsg[];
  updatedAt: number;
}

type ThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';
type SpeedMode = 'instant' | 'deep';

interface AiChatbotModalProps {
  open: boolean;
  onClose: () => void;
  onNotice?: (msg: string) => void;
}

const STORAGE_KEY = 'rl_ai_chat_sessions_v1';
const SETTINGS_KEY = 'rl_ai_chat_settings_v1';

const PERSONAS: { id: string; label: string; prompt: string }[] = [
  {
    id: 'general',
    label: 'All-Purpose Expert',
    prompt:
      'You are a brilliant, warm, crystal-clear assistant. Answer any question in the world accurately, clearly, and thoroughly using clean Markdown structure.',
  },
  {
    id: 'bible',
    label: 'Scripture & Theology Guide',
    prompt:
      'You are a reverent, deeply knowledgeable Bible scholar and teacher. Give balanced, Scripture-grounded explanations with chapter and verse references.',
  },
  {
    id: 'teacher',
    label: 'Patient Tutor',
    prompt:
      'You are an extraordinary tutor. Explain complex topics step-by-step in simple language with clear real-world examples and quick summaries.',
  },
  {
    id: 'writer',
    label: 'Master Writer & Editor',
    prompt:
      'You are an eloquent writer, sermon drafter, and editor. Produce crisp, compelling prose, poems, speeches, emails, and outlines.',
  },
  {
    id: 'coder',
    label: 'Senior Engineer',
    prompt:
      'You are a senior software engineer. Provide clean, working code, concise debugging steps, and practical architecture advice.',
  },
];

const STARTER_PROMPTS = [
  'Explain how prayer transforms the human heart with Scripture references',
  'Create a 7-day study plan to understand the Gospel of John',
  'Help me draft a warm speech for a community fellowship gathering',
  'Summarize the basics of starting a small business on zero budget',
];

function renderInlineFormatted(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  let key = 0;
  while ((m = regex.exec(text)) !== null) {
    if (m.index > lastIdx) parts.push(text.slice(lastIdx, m.index));
    const token = m[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={key++} className="font-semibold">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={key++}
          className="rounded bg-slate-200/70 dark:bg-slate-800 px-1.5 py-0.5 text-[0.88em] font-mono"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(
        <em key={key++} className="italic">
          {token.slice(1, -1)}
        </em>,
      );
    }
    lastIdx = regex.lastIndex;
  }
  if (lastIdx < text.length) parts.push(text.slice(lastIdx));
  return parts;
}

/**
 * Safe lightweight Markdown renderer (zero dangerouslySetInnerHTML).
 */
function SafeMarkdown({ text }: { text: string }) {
  const lines = text.split(/\r?\n/);
  const blocks: React.ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Code block
    if (line.trim().startsWith('```')) {
      const lang = line.trim().slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i++;
      }
      i++;
      blocks.push(
        <div
          key={key++}
          className="my-2 rounded-2xl bg-slate-900 text-slate-100 overflow-x-auto border border-slate-800"
        >
          {lang && (
            <div className="px-3.5 py-1.5 text-[10px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
              {lang}
            </div>
          )}
          <pre className="p-3.5 text-xs font-mono leading-relaxed whitespace-pre">
            {codeLines.join('\n')}
          </pre>
        </div>,
      );
      continue;
    }

    // Headings
    const headingMatch = /^(#{1,3})\s+(.*)$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const content = renderInlineFormatted(headingMatch[2]);
      blocks.push(
        level === 1 ? (
          <h3 key={key++} className="text-base font-semibold mt-3 mb-1">
            {content}
          </h3>
        ) : (
          <h4 key={key++} className="text-sm font-semibold mt-2.5 mb-1">
            {content}
          </h4>
        ),
      );
      i++;
      continue;
    }

    // Unordered list
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*[-*•]\s+/, ''));
        i++;
      }
      blocks.push(
        <ul key={key++} className="list-disc pl-5 space-y-1 my-1.5">
          {items.map((it, idx) => (
            <li key={idx}>{renderInlineFormatted(it)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*\d+\.\s+/, ''));
        i++;
      }
      blocks.push(
        <ol key={key++} className="list-decimal pl-5 space-y-1 my-1.5">
          {items.map((it, idx) => (
            <li key={idx}>{renderInlineFormatted(it)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    // Blank line
    if (!line.trim()) {
      blocks.push(<div key={key++} className="h-1.5" />);
      i++;
      continue;
    }

    // Paragraph
    blocks.push(
      <p key={key++} className="leading-relaxed">
        {renderInlineFormatted(line)}
      </p>,
    );
    i++;
  }

  return <div className="space-y-1 text-sm break-words">{blocks}</div>;
}

function loadSessions(): ChatSession[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ChatSession[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function AiChatbotModal({ open, onClose, onNotice }: AiChatbotModalProps) {
  const [sessions, setSessions] = useState<ChatSession[]>(() => loadSessions());
  const [activeId, setActiveId] = useState<string>(() => {
    const existing = loadSessions();
    return existing[0]?.id || '';
  });
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [showSidebar, setShowSidebar] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [speedMode, setSpeedMode] = useState<SpeedMode>(() => {
    try {
      const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') as { speedMode?: SpeedMode };
      return s.speedMode === 'deep' ? 'deep' : 'instant';
    } catch {
      return 'instant';
    }
  });
  const [thinkingLevel, setThinkingLevel] = useState<ThinkingLevel>(() => {
    try {
      const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') as { thinkingLevel?: ThinkingLevel };
      return s.thinkingLevel || 'low';
    } catch {
      return 'low';
    }
  });
  const [personaId, setPersonaId] = useState<string>(() => {
    try {
      const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') as { personaId?: string };
      return s.personaId || 'general';
    } catch {
      return 'general';
    }
  });
  const [customPrompt, setCustomPrompt] = useState<string>(() => {
    try {
      const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') as { customPrompt?: string };
      return s.customPrompt || '';
    } catch {
      return '';
    }
  });

  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions.slice(0, 40)));
    } catch {
      // ignore quota
    }
  }, [sessions]);

  useEffect(() => {
    try {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({ speedMode, thinkingLevel, personaId, customPrompt }),
      );
    } catch {
      // ignore
    }
  }, [speedMode, thinkingLevel, personaId, customPrompt]);

  const activeSession = sessions.find((s) => s.id === activeId) || null;
  const messages = activeSession?.messages || [];

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, streaming]);

  if (!open) return null;

  const createNewChat = () => {
    if (streaming) stopStreaming();
    const id = `chat-${Date.now()}`;
    const session: ChatSession = {
      id,
      title: 'New Conversation',
      messages: [],
      updatedAt: Date.now(),
    };
    setSessions((prev) => [session, ...prev]);
    setActiveId(id);
    setShowSidebar(false);
  };

  const deleteSession = (id: string) => {
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== id);
      if (activeId === id) setActiveId(next[0]?.id || '');
      return next;
    });
  };

  const stopStreaming = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStreaming(false);
  };

  const sendMessage = async (overrideText?: string) => {
    const content = (overrideText ?? input).trim();
    if (!content || streaming) return;
    setInput('');

    let targetId = activeId;
    let baseMessages: ChatMsg[] = [];
    if (!targetId || !sessions.some((s) => s.id === targetId)) {
      targetId = `chat-${Date.now()}`;
      const newSession: ChatSession = {
        id: targetId,
        title: content.slice(0, 48),
        messages: [],
        updatedAt: Date.now(),
      };
      setSessions((prev) => [newSession, ...prev]);
      setActiveId(targetId);
    } else {
      baseMessages = sessions.find((s) => s.id === targetId)?.messages || [];
    }

    const userMsg: ChatMsg = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: content,
      createdAt: Date.now(),
    };
    const modelMsgId = `m-${Date.now() + 1}`;
    const modelPlaceholder: ChatMsg = {
      id: modelMsgId,
      role: 'model',
      text: '',
      createdAt: Date.now(),
    };

    const nextHistory = [...baseMessages, userMsg];
    setSessions((prev) =>
      prev.map((s) =>
        s.id === targetId
          ? {
              ...s,
              title: s.messages.length === 0 ? content.slice(0, 48) : s.title,
              messages: [...s.messages, userMsg, modelPlaceholder],
              updatedAt: Date.now(),
            }
          : s,
      ),
    );

    const persona = PERSONAS.find((p) => p.id === personaId) || PERSONAS[0];
    const systemInstruction = customPrompt.trim() || persona.prompt;

    const controller = new AbortController();
    abortRef.current = controller;
    setStreaming(true);

    try {
      const res = await fetch('/api/gemini/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({ role: m.role, text: m.text })),
          systemInstruction,
          speedMode,
          ...(speedMode === 'deep' ? { thinkingLevel } : {}),
        }),
        signal: controller.signal,
      });

      const contentType = res.headers.get('content-type') || '';
      let assembled = '';
      if (!res.ok) {
        const rawText = await res.text().catch(() => '');
        let errMsg = `Chat request failed (${res.status}).`;
        try {
          const parsed = JSON.parse(rawText) as { error?: string };
          if (parsed?.error) errMsg = parsed.error;
        } catch {
          if (rawText && rawText.length < 240 && !rawText.trimStart().startsWith('<')) {
            errMsg = rawText.trim();
          }
        }
        throw new Error(errMsg);
      }

      if (!contentType.includes('text/event-stream')) {
        const rawText = await res.text().catch(() => '');
        try {
          const parsed = JSON.parse(rawText) as { text?: string; error?: string };
          if (parsed?.error) throw new Error(parsed.error);
          if (parsed?.text) {
            assembled = parsed.text;
            setSessions((prev) =>
              prev.map((s) =>
                s.id === targetId
                  ? {
                      ...s,
                      messages: s.messages.map((m) =>
                        m.id === modelMsgId ? { ...m, text: assembled } : m,
                      ),
                    }
                  : s,
              ),
            );
            return;
          }
        } catch (parseErr) {
          if (parseErr instanceof Error && parseErr.message && !rawText.trimStart().startsWith('<')) {
            throw parseErr;
          }
        }
        throw new Error('Unexpected response from server. Please retry.');
      }

      const reader = res.body?.getReader();
      if (!reader) throw new Error('Streaming is not available in this browser.');
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() || '';
        for (const ev of events) {
          const line = ev.split('\n').find((l) => l.startsWith('data:'));
          if (!line) continue;
          const raw = line.slice(5).trim();
          if (!raw) continue;
          const payload = JSON.parse(raw) as { delta?: string; error?: string; done?: boolean };
          if (payload.error) throw new Error(payload.error);
          if (payload.delta) {
            assembled += payload.delta;
            setSessions((prev) =>
              prev.map((s) =>
                s.id === targetId
                  ? {
                      ...s,
                      messages: s.messages.map((m) =>
                        m.id === modelMsgId ? { ...m, text: assembled } : m,
                      ),
                    }
                  : s,
              ),
            );
          }
        }
      }

      if (!assembled.trim()) {
        throw new Error('No reply received. Tap send to try again.');
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        const msg = err instanceof Error ? err.message : 'Connection error.';
        setSessions((prev) =>
          prev.map((s) =>
            s.id === targetId
              ? {
                  ...s,
                  messages: s.messages.map((m) =>
                    m.id === modelMsgId
                      ? { ...m, text: m.text ? `${m.text}\n\n[Error: ${msg}]` : `Error: ${msg}` }
                      : m,
                  ),
                }
              : s,
          ),
        );
      }
    } finally {
      abortRef.current = null;
      setStreaming(false);
    }
  };

  const copyMessage = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      onNotice?.('Copied message.');
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#f8f9fc] dark:bg-[#0f1115] text-[#1f1f1f] dark:text-slate-100">
      {/* Header */}
      <header className="flex items-center justify-between gap-2 px-3 sm:px-5 py-3 bg-white dark:bg-[#1a1d24] border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => setShowSidebar((v) => !v)}
            aria-label="Conversations"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Menu className="h-4 w-4" />
          </button>
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold truncate">Ask Anything AI</h2>
            <p className="text-[11px] text-slate-500 truncate">
              {PERSONAS.find((p) => p.id === personaId)?.label} ·{' '}
              {speedMode === 'instant' ? 'Instant Replies' : `Deep (${thinkingLevel})`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={createNewChat}
            aria-label="New chat"
            className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] px-3 py-1.5 text-xs font-medium"
          >
            <Plus className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">New Chat</span>
          </button>
          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            aria-label="Chat settings"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </header>

      <div className="flex-1 flex min-h-0 relative">
        {/* Sidebar History */}
        {showSidebar && (
          <aside className="absolute sm:static inset-y-0 left-0 z-20 w-72 bg-white dark:bg-[#1a1d24] border-r border-slate-200 dark:border-slate-800 flex flex-col shadow-xl sm:shadow-none">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-slate-800">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                History ({sessions.length})
              </span>
              <button
                type="button"
                onClick={() => setShowSidebar(false)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close history"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1">
              {sessions.length === 0 ? (
                <p className="p-3 text-xs text-slate-500">No conversations yet.</p>
              ) : (
                sessions.map((s) => (
                  <div
                    key={s.id}
                    className={`group flex items-center gap-2 rounded-xl px-3 py-2 text-xs cursor-pointer ${
                      s.id === activeId
                        ? 'bg-[var(--accent-soft)] text-[var(--accent-soft-fg)] font-medium'
                        : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                    onClick={() => {
                      setActiveId(s.id);
                      setShowSidebar(false);
                    }}
                  >
                    <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-70" />
                    <span className="flex-1 truncate">{s.title}</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteSession(s.id);
                      }}
                      className="opacity-60 hover:opacity-100 p-1 rounded"
                      aria-label="Delete chat"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </aside>
        )}

        {/* Chat Area */}
        <div className="flex-1 flex flex-col min-w-0">
          {showSettings && (
            <div className="bg-white dark:bg-[#1a1d24] border-b border-slate-200 dark:border-slate-800 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Assistant Settings
                </span>
                <button
                  type="button"
                  onClick={() => setShowSettings(false)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">Persona</label>
                  <select
                    value={personaId}
                    onChange={(e) => setPersonaId(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                  >
                    {PERSONAS.map((p) => (
                      <option key={p.id} value={p.id} className="bg-white dark:bg-[#1a1d24]">
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Response Speed
                  </label>
                  <div className="inline-flex w-full rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
                    <button
                      type="button"
                      onClick={() => setSpeedMode('instant')}
                      className={`flex-1 rounded-lg py-1.5 text-[11px] font-medium ${
                        speedMode === 'instant' ? 'bg-white dark:bg-[#1a1d24] shadow-sm text-[var(--accent)]' : 'text-slate-500'
                      }`}
                    >
                      Instant (Recommended)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSpeedMode('deep')}
                      className={`flex-1 rounded-lg py-1.5 text-[11px] font-medium ${
                        speedMode === 'deep' ? 'bg-white dark:bg-[#1a1d24] shadow-sm text-[var(--accent)]' : 'text-slate-500'
                      }`}
                    >
                      Deep Reasoning
                    </button>
                  </div>
                </div>
              </div>
              {speedMode === 'deep' && (
                <div>
                  <label className="block text-[11px] font-medium text-slate-500 mb-1">
                    Thinking Depth (Deep Reasoning only)
                  </label>
                  <div className="inline-flex w-full rounded-xl bg-slate-100 dark:bg-slate-800 p-1">
                    {(['minimal', 'low', 'medium', 'high'] as ThinkingLevel[]).map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => setThinkingLevel(lvl)}
                        className={`flex-1 rounded-lg py-1.5 text-[11px] font-medium capitalize ${
                          thinkingLevel === lvl ? 'bg-white dark:bg-[#1a1d24] shadow-sm' : 'text-slate-500'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <label className="block text-[11px] font-medium text-slate-500 mb-1">
                  Custom Instructions (optional)
                </label>
                <textarea
                  value={customPrompt}
                  onChange={(e) => setCustomPrompt(e.target.value)}
                  rows={2}
                  placeholder="Override persona style, language, or response format..."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs focus:border-[var(--accent)] focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-4">
            <div className="max-w-3xl mx-auto space-y-4">
              {messages.length === 0 ? (
                <div className="py-10 text-center space-y-5">
                  <div className="inline-flex h-14 w-14 items-center justify-center rounded-3xl bg-[var(--accent-soft)] text-[var(--accent)]">
                    <Sparkles className="h-7 w-7" />
                  </div>
                  <div>
                    <h3 className="font-display text-xl font-semibold">Ask Anything in the World</h3>
                    <p className="mt-1 text-sm text-slate-500 max-w-md mx-auto">
                      Faith, science, coding, languages (including Runyankore-Rukiga, Luganda, Kiswahili), writing, business, or everyday questions.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left max-w-2xl mx-auto">
                    {STARTER_PROMPTS.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => void sendMessage(prompt)}
                        className="rounded-2xl bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800 hover:border-[var(--accent)] p-3.5 text-xs leading-relaxed transition-colors"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[90%] sm:max-w-[82%] rounded-3xl px-4 py-3 ${
                        m.role === 'user'
                          ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                          : 'bg-white dark:bg-[#1a1d24] border border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {m.role === 'user' ? (
                        <p className="text-sm whitespace-pre-wrap leading-relaxed">{m.text}</p>
                      ) : m.text ? (
                        <>
                          <SafeMarkdown text={m.text} />
                          <div className="mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                            <button
                              type="button"
                              onClick={() => void copyMessage(m.id, m.text)}
                              className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-[var(--accent)]"
                            >
                              {copiedId === m.id ? (
                                <Check className="h-3 w-3 text-emerald-500" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                              {copiedId === m.id ? 'Copied' : 'Copy'}
                            </button>
                          </div>
                        </>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                          <span className="h-2 w-2 rounded-full bg-[var(--accent)] animate-pulse" />
                          Thinking…
                        </span>
                      )}
                    </div>
                  </div>
                ))
              )}
              <div ref={endRef} />
            </div>
          </div>

          {/* Input Composer */}
          <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#1a1d24] p-3 sm:p-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void sendMessage();
              }}
              className="max-w-3xl mx-auto flex items-end gap-2"
            >
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage();
                  }
                }}
                rows={1}
                placeholder="Type any question…"
                className="flex-1 max-h-36 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0f1115] px-4 py-2.5 text-sm focus:border-[var(--accent)] focus:outline-none resize-none"
              />
              {streaming ? (
                <button
                  type="button"
                  onClick={stopStreaming}
                  aria-label="Stop response"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-rose-600 text-white hover:bg-rose-700"
                >
                  <Square className="h-4 w-4 fill-current" />
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  aria-label="Send message"
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-40"
                >
                  <Send className="h-4 w-4" />
                </button>
              )}
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
