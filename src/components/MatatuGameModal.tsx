import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  X,
  RotateCcw,
  SlidersHorizontal,
  BookOpen,
  Trophy,
  Volume2,
  VolumeX,
  Sparkles,
  Layers,
} from 'lucide-react';

type Suit = 'spades' | 'hearts' | 'diamonds' | 'clubs';
type Rank = 'A' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K' | 'JOKER';

interface Card {
  id: string;
  suit: Suit;
  rank: Rank;
}

type Difficulty = 'easy' | 'smart' | 'master';
type TableTheme = 'emerald' | 'royal' | 'walnut' | 'midnight';

interface RoundRecord {
  round: number;
  winner: 'player' | 'ai';
  playerAdded: number;
  aiAdded: number;
  playerTotal: number;
  aiTotal: number;
}

interface GameStats {
  wins: number;
  losses: number;
  bestStreak: number;
  currentStreak: number;
}

interface MatatuGameModalProps {
  open: boolean;
  onClose: () => void;
  soundEffectsEnabled?: boolean;
}

const SUITS: Suit[] = ['spades', 'hearts', 'diamonds', 'clubs'];
const RANKS: Exclude<Rank, 'JOKER'>[] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const STATS_KEY = 'rl_matatu_stats_v1';

const SUIT_META: Record<Suit, { symbol: string; color: string; label: string }> = {
  spades: { symbol: '♠', color: 'text-slate-900', label: 'Spades' },
  hearts: { symbol: '♥', color: 'text-rose-600', label: 'Hearts' },
  diamonds: { symbol: '♦', color: 'text-rose-600', label: 'Diamonds' },
  clubs: { symbol: '♣', color: 'text-slate-900', label: 'Clubs' },
};

const TABLE_STYLES: Record<TableTheme, { label: string; bg: string; ring: string }> = {
  emerald: {
    label: 'Classic Felt',
    bg: 'from-emerald-900 via-emerald-800 to-teal-950',
    ring: 'border-emerald-400/25',
  },
  royal: {
    label: 'Royal Indigo',
    bg: 'from-indigo-950 via-blue-900 to-slate-950',
    ring: 'border-sky-300/25',
  },
  walnut: {
    label: 'Warm Amber',
    bg: 'from-amber-950 via-stone-900 to-neutral-950',
    ring: 'border-amber-300/25',
  },
  midnight: {
    label: 'Velvet Night',
    bg: 'from-slate-950 via-zinc-900 to-slate-950',
    ring: 'border-slate-500/30',
  },
};

function createDeck(includeJokers: boolean): Card[] {
  const deck: Card[] = [];
  let seq = 0;
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ id: `${suit}-${rank}-${seq++}`, suit, rank });
    }
  }
  if (includeJokers) {
    deck.push({ id: `joker-r-${seq++}`, suit: 'hearts', rank: 'JOKER' });
    deck.push({ id: `joker-b-${seq++}`, suit: 'spades', rank: 'JOKER' });
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function cardPoints(card: Card, enablePick3: boolean): number {
  switch (card.rank) {
    case 'JOKER':
      return 50;
    case '2':
      return 20;
    case '3':
      return enablePick3 ? 30 : 3;
    case 'A':
      return 15;
    case 'K':
    case 'Q':
    case 'J':
      return 10;
    default:
      return Number(card.rank) || 0;
  }
}

function handPoints(hand: Card[], enablePick3: boolean): number {
  return hand.reduce((sum, c) => sum + cardPoints(c, enablePick3), 0);
}

function loadStats(): GameStats {
  try {
    const parsed = JSON.parse(localStorage.getItem(STATS_KEY) || '{}') as Partial<GameStats>;
    return {
      wins: Number(parsed.wins) || 0,
      losses: Number(parsed.losses) || 0,
      bestStreak: Number(parsed.bestStreak) || 0,
      currentStreak: Number(parsed.currentStreak) || 0,
    };
  } catch {
    return { wins: 0, losses: 0, bestStreak: 0, currentStreak: 0 };
  }
}

function playCardClick(enabled: boolean, pitch = 520) {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(pitch, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.65, ctx.currentTime + 0.055);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.06);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.065);
    osc.onended = () => void ctx.close();
  } catch {
    // ignore audio block
  }
}

function PlayingCard({
  card,
  faceDown = false,
  highlight = false,
  onClick,
  disabled = false,
  compact = false,
}: {
  card?: Card;
  faceDown?: boolean;
  highlight?: boolean;
  onClick?: () => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const size = compact
    ? 'w-12 h-16 sm:w-14 sm:h-20'
    : 'w-16 h-24 sm:w-20 sm:h-28';

  if (faceDown || !card) {
    return (
      <div
        className={`${size} rounded-xl border-2 border-white/40 bg-gradient-to-br from-indigo-700 via-blue-800 to-slate-900 shadow-lg flex items-center justify-center shrink-0`}
      >
        <div className="w-[76%] h-[80%] rounded-lg border border-amber-300/40 bg-[radial-gradient(circle_at_center,rgba(255,255,255,0.16),transparent_70%)] flex items-center justify-center">
          <Sparkles className="h-4 w-4 text-amber-200/70" />
        </div>
      </div>
    );
  }

  const meta = SUIT_META[card.suit];
  const isJoker = card.rank === 'JOKER';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`${size} rounded-xl bg-white border-2 shadow-lg relative flex flex-col items-center justify-center shrink-0 transition-transform select-none ${
        highlight
          ? 'border-amber-400 ring-2 ring-amber-300/80 -translate-y-1.5 hover:-translate-y-3 cursor-pointer'
          : disabled
            ? 'border-slate-300 opacity-75 cursor-default'
            : 'border-slate-200 hover:-translate-y-1 cursor-pointer'
      }`}
    >
      <span
        className={`absolute top-1 left-1.5 font-bold leading-none ${compact ? 'text-[10px]' : 'text-xs sm:text-sm'} ${
          isJoker ? 'text-purple-700' : meta.color
        }`}
      >
        {isJoker ? '★' : card.rank}
      </span>
      <span
        className={`leading-none ${compact ? 'text-xl' : 'text-2xl sm:text-3xl'} ${
          isJoker ? 'text-purple-700' : meta.color
        }`}
      >
        {isJoker ? '🃏' : meta.symbol}
      </span>
      <span
        className={`absolute bottom-1 right-1.5 font-bold leading-none rotate-180 ${compact ? 'text-[10px]' : 'text-xs sm:text-sm'} ${
          isJoker ? 'text-purple-700' : meta.color
        }`}
      >
        {isJoker ? '★' : card.rank}
      </span>
    </button>
  );
}

export function MatatuGameModal({ open, onClose, soundEffectsEnabled = true }: MatatuGameModalProps) {
  const [difficulty, setDifficulty] = useState<Difficulty>('smart');
  const [targetScore, setTargetScore] = useState<number>(100);
  const [tableTheme, setTableTheme] = useState<TableTheme>('emerald');
  const [enablePick3, setEnablePick3] = useState<boolean>(true);
  const [includeJokers, setIncludeJokers] = useState<boolean>(false);
  const [soundOn, setSoundOn] = useState<boolean>(soundEffectsEnabled);

  const [showSettings, setShowSettings] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [showScores, setShowScores] = useState(false);

  const [deck, setDeck] = useState<Card[]>([]);
  const [discard, setDiscard] = useState<Card[]>([]);
  const [playerHand, setPlayerHand] = useState<Card[]>([]);
  const [aiHand, setAiHand] = useState<Card[]>([]);
  const [activeSuit, setActiveSuit] = useState<Suit>('spades');
  const [turn, setTurn] = useState<'player' | 'ai'>('player');
  const [pendingDraw, setPendingDraw] = useState<number>(0);
  const [pendingPenaltyRank, setPendingPenaltyRank] = useState<'2' | '3' | 'JOKER' | null>(null);
  const [cutSuitActive, setCutSuitActive] = useState<boolean>(false);
  const [awaitingSuitPick, setAwaitingSuitPick] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string>('Your turn! Match suit, rank, or play an Ace.');
  const [roundNumber, setRoundNumber] = useState<number>(1);
  const [playerTotalScore, setPlayerTotalScore] = useState<number>(0);
  const [aiTotalScore, setAiTotalScore] = useState<number>(0);
  const [roundHistory, setRoundHistory] = useState<RoundRecord[]>([]);
  const [roundOver, setRoundOver] = useState<{ winner: 'player' | 'ai'; added: number; matchOver: boolean } | null>(
    null,
  );
  const [stats, setStats] = useState<GameStats>(() => loadStats());

  const aiTimerRef = useRef<number | null>(null);

  const topCard = discard[discard.length - 1];

  const startRound = useCallback(
    (resetMatch = false) => {
      if (aiTimerRef.current) window.clearTimeout(aiTimerRef.current);
      const fresh = createDeck(includeJokers);
      const pHand = fresh.splice(0, 7);
      const aHand = fresh.splice(0, 7);
      // Pick first non-special starter card
      let starterIdx = fresh.findIndex((c) => !['A', '2', '3', '7', '8', 'J', 'JOKER'].includes(c.rank));
      if (starterIdx < 0) starterIdx = 0;
      const starter = fresh.splice(starterIdx, 1)[0];

      setDeck(fresh);
      setDiscard([starter]);
      setPlayerHand(pHand);
      setAiHand(aHand);
      setActiveSuit(starter.suit);
      setPendingDraw(0);
      setPendingPenaltyRank(null);
      setCutSuitActive(false);
      setAwaitingSuitPick(false);
      setRoundOver(null);
      setTurn('player');
      setStatusMsg(`Round ${resetMatch ? 1 : roundNumber} started. Your turn!`);
      if (resetMatch) {
        setRoundNumber(1);
        setPlayerTotalScore(0);
        setAiTotalScore(0);
        setRoundHistory([]);
      }
      playCardClick(soundOn, 480);
    },
    [includeJokers, roundNumber, soundOn],
  );

  useEffect(() => {
    if (open && discard.length === 0) {
      startRound(true);
    }
  }, [open, discard.length, startRound]);

  useEffect(() => {
    return () => {
      if (aiTimerRef.current) window.clearTimeout(aiTimerRef.current);
    };
  }, []);

  const drawFromDeck = useCallback(
    (count: number, currentDeck: Card[], currentDiscard: Card[]): { drawn: Card[]; nextDeck: Card[]; nextDiscard: Card[] } => {
      let d = [...currentDeck];
      let disc = [...currentDiscard];
      const drawn: Card[] = [];
      for (let i = 0; i < count; i++) {
        if (d.length === 0) {
          if (disc.length <= 1) break;
          const top = disc[disc.length - 1];
          const recycled = disc.slice(0, -1);
          for (let k = recycled.length - 1; k > 0; k--) {
            const j = Math.floor(Math.random() * (k + 1));
            [recycled[k], recycled[j]] = [recycled[j], recycled[k]];
          }
          d = recycled;
          disc = [top];
        }
        const c = d.pop();
        if (c) drawn.push(c);
      }
      return { drawn, nextDeck: d, nextDiscard: disc };
    },
    [],
  );

  const isPlayable = useCallback(
    (card: Card): boolean => {
      if (!topCard) return false;
      // Stackable draw penalty
      if (pendingDraw > 0) {
        if (card.rank === 'JOKER') return true;
        if (pendingPenaltyRank === '2' && card.rank === '2') return true;
        if (pendingPenaltyRank === '3' && enablePick3 && card.rank === '3') return true;
        if (pendingPenaltyRank === 'JOKER' && (card.rank === '2' || (enablePick3 && card.rank === '3'))) return true;
        return false;
      }
      // After a 7 (Cut) any card of the same suit plays, or another 7
      if (cutSuitActive) {
        return card.suit === activeSuit || card.rank === '7' || card.rank === 'A' || card.rank === 'JOKER';
      }
      if (card.rank === 'A' || card.rank === 'JOKER') return true;
      return card.suit === activeSuit || card.rank === topCard.rank;
    },
    [topCard, pendingDraw, pendingPenaltyRank, enablePick3, cutSuitActive, activeSuit],
  );

  const finishRound = useCallback(
    (winner: 'player' | 'ai', finalPHand: Card[], finalAHand: Card[]) => {
      const pAdd = winner === 'player' ? 0 : handPoints(finalPHand, enablePick3);
      const aAdd = winner === 'ai' ? 0 : handPoints(finalAHand, enablePick3);
      const nextPTotal = playerTotalScore + pAdd;
      const nextATotal = aiTotalScore + aAdd;
      const matchOver = nextPTotal >= targetScore || nextATotal >= targetScore;

      setPlayerTotalScore(nextPTotal);
      setAiTotalScore(nextATotal);
      setRoundHistory((prev) => [
        {
          round: roundNumber,
          winner,
          playerAdded: pAdd,
          aiAdded: aAdd,
          playerTotal: nextPTotal,
          aiTotal: nextATotal,
        },
        ...prev,
      ]);
      setRoundOver({
        winner,
        added: winner === 'player' ? aAdd : pAdd,
        matchOver,
      });
      setStatusMsg(
        winner === 'player'
          ? `MATATU! You won Round ${roundNumber}! System gets +${aAdd} pts.`
          : `System won Round ${roundNumber}! You get +${pAdd} pts.`,
      );
      playCardClick(soundOn, winner === 'player' ? 760 : 280);

      if (matchOver) {
        const playerWonMatch = nextPTotal < nextATotal;
        setStats((prev) => {
          const streak = playerWonMatch ? prev.currentStreak + 1 : 0;
          const updated: GameStats = {
            wins: prev.wins + (playerWonMatch ? 1 : 0),
            losses: prev.losses + (playerWonMatch ? 0 : 1),
            currentStreak: streak,
            bestStreak: Math.max(prev.bestStreak, streak),
          };
          try {
            localStorage.setItem(STATS_KEY, JSON.stringify(updated));
          } catch {
            // ignore
          }
          return updated;
        });
      }
    },
    [aiTotalScore, enablePick3, playerTotalScore, roundNumber, soundOn, targetScore],
  );

  const commitCardPlay = useCallback(
    (who: 'player' | 'ai', card: Card, chosenSuit?: Suit) => {
      const nextHand = (who === 'player' ? playerHand : aiHand).filter((c) => c.id !== card.id);
      const nextDiscard = [...discard, card];
      setDiscard(nextDiscard);
      if (who === 'player') setPlayerHand(nextHand);
      else setAiHand(nextHand);
      playCardClick(soundOn, who === 'player' ? 620 : 420);

      const newSuit = chosenSuit || card.suit;
      setActiveSuit(newSuit);
      setCutSuitActive(card.rank === '7');

      // Check victory (cannot finish strictly with a penalty or Ace? Classic Matatu allows finishing on any non-Ace/Joker or any card — keep joyful: allow winning on emptying hand!)
      if (nextHand.length === 0) {
        finishRound(who, who === 'player' ? nextHand : playerHand, who === 'ai' ? nextHand : aiHand);
        return;
      }

      if (card.rank === '2') {
        setPendingDraw((d) => d + 2);
        setPendingPenaltyRank('2');
        setTurn(who === 'player' ? 'ai' : 'player');
        setStatusMsg(`${who === 'player' ? 'You' : 'System'} played 2! Next player picks +${pendingDraw + 2} (or stacks 2).`);
        return;
      }
      if (card.rank === '3' && enablePick3) {
        setPendingDraw((d) => d + 3);
        setPendingPenaltyRank('3');
        setTurn(who === 'player' ? 'ai' : 'player');
        setStatusMsg(`${who === 'player' ? 'You' : 'System'} played 3! Next player picks +${pendingDraw + 3} (or stacks 3).`);
        return;
      }
      if (card.rank === 'JOKER') {
        setPendingDraw((d) => d + 4);
        setPendingPenaltyRank('JOKER');
        setTurn(who === 'player' ? 'ai' : 'player');
        setStatusMsg(`${who === 'player' ? 'You' : 'System'} played JOKER! Next player picks +${pendingDraw + 4}!`);
        return;
      }
      if (card.rank === 'J' || card.rank === '8') {
        setPendingDraw(0);
        setPendingPenaltyRank(null);
        setTurn(who);
        setStatusMsg(`${who === 'player' ? 'You' : 'System'} played ${card.rank} — Skip! ${who === 'player' ? 'Play again!' : 'System plays again.'}`);
        return;
      }
      if (card.rank === '7') {
        setPendingDraw(0);
        setPendingPenaltyRank(null);
        setTurn(who === 'player' ? 'ai' : 'player');
        setStatusMsg(`${who === 'player' ? 'You' : 'System'} played 7 (${SUIT_META[newSuit].label}). Match suit!`);
        return;
      }
      if (card.rank === 'A') {
        setPendingDraw(0);
        setPendingPenaltyRank(null);
        setTurn(who === 'player' ? 'ai' : 'player');
        setStatusMsg(`${who === 'player' ? 'You' : 'System'} played Ace! Suit changed to ${SUIT_META[newSuit].symbol} ${SUIT_META[newSuit].label}.`);
        return;
      }

      setPendingDraw(0);
      setPendingPenaltyRank(null);
      setTurn(who === 'player' ? 'ai' : 'player');
      setStatusMsg(who === 'player' ? 'System is thinking…' : 'Your turn!');
    },
    [aiHand, discard, enablePick3, finishRound, pendingDraw, playerHand, soundOn],
  );

  const handlePlayerCard = (card: Card) => {
    if (turn !== 'player' || roundOver || awaitingSuitPick) return;
    if (!isPlayable(card)) {
      setStatusMsg('That card does not match! Play a matching suit/rank, Ace, or draw a card.');
      playCardClick(soundOn, 240);
      return;
    }
    if (card.rank === 'A') {
      // Temporarily store selected Ace & ask for suit
      setPendingAce(card);
      setAwaitingSuitPick(true);
      return;
    }
    commitCardPlay('player', card);
  };

  const [pendingAce, setPendingAce] = useState<Card | null>(null);

  const handlePickSuit = (suit: Suit) => {
    if (!pendingAce) return;
    const card = pendingAce;
    setPendingAce(null);
    setAwaitingSuitPick(false);
    commitCardPlay('player', card, suit);
  };

  const handlePlayerDraw = () => {
    if (turn !== 'player' || roundOver || awaitingSuitPick) return;
    const count = pendingDraw > 0 ? pendingDraw : 1;
    const { drawn, nextDeck, nextDiscard } = drawFromDeck(count, deck, discard);
    setDeck(nextDeck);
    setDiscard(nextDiscard);
    setPlayerHand((prev) => [...prev, ...drawn]);
    setPendingDraw(0);
    setPendingPenaltyRank(null);
    setCutSuitActive(false);
    setTurn('ai');
    setStatusMsg(
      count > 1
        ? `You drew ${drawn.length} penalty cards. System's turn.`
        : 'You drew 1 card. System’s turn.',
    );
    playCardClick(soundOn, 360);
  };

  // System AI turn engine
  useEffect(() => {
    if (!open || turn !== 'ai' || roundOver) return;
    const delay = difficulty === 'easy' ? 750 : difficulty === 'smart' ? 620 : 520;
    aiTimerRef.current = window.setTimeout(() => {
      const playable = aiHand.filter((c) => isPlayable(c));
      if (playable.length === 0) {
        const count = pendingDraw > 0 ? pendingDraw : 1;
        const { drawn, nextDeck, nextDiscard } = drawFromDeck(count, deck, discard);
        setDeck(nextDeck);
        setDiscard(nextDiscard);
        setAiHand((prev) => [...prev, ...drawn]);
        setPendingDraw(0);
        setPendingPenaltyRank(null);
        setCutSuitActive(false);
        setTurn('player');
        setStatusMsg(
          count > 1
            ? `System drew ${drawn.length} penalty cards! Your turn.`
            : 'System drew 1 card. Your turn!',
        );
        playCardClick(soundOn, 340);
        return;
      }

      let chosen = playable[0];
      if (difficulty === 'easy') {
        chosen = playable[Math.floor(Math.random() * playable.length)];
      } else {
        // Smart / Master: prioritize penalty stacking, skips, high-point dumps, save Aces for last
        const scoreChoice = (c: Card): number => {
          if (pendingDraw > 0) return c.rank === '2' || c.rank === '3' ? 100 : 80;
          if (c.rank === 'J' || c.rank === '8') return difficulty === 'master' ? 92 : 78;
          if (c.rank === '2' || (c.rank === '3' && enablePick3)) {
            return difficulty === 'master' && playerHand.length <= 2 ? 98 : 74;
          }
          if (c.rank === 'A') return aiHand.length <= 2 ? 90 : 18;
          return cardPoints(c, enablePick3) + (difficulty === 'master' ? 5 : 0);
        };
        chosen = [...playable].sort((a, b) => scoreChoice(b) - scoreChoice(a))[0];
      }

      let bestSuit: Suit = chosen.suit;
      if (chosen.rank === 'A') {
        const counts: Record<Suit, number> = { spades: 0, hearts: 0, diamonds: 0, clubs: 0 };
        aiHand.forEach((c) => {
          if (c.id !== chosen.id && c.rank !== 'JOKER') counts[c.suit]++;
        });
        bestSuit = SUITS.sort((a, b) => counts[b] - counts[a])[0];
      }
      commitCardPlay('ai', chosen, bestSuit);
    }, delay);

    return () => {
      if (aiTimerRef.current) window.clearTimeout(aiTimerRef.current);
    };
  }, [
    open,
    turn,
    roundOver,
    aiHand,
    deck,
    discard,
    difficulty,
    enablePick3,
    isPlayable,
    pendingDraw,
    playerHand.length,
    drawFromDeck,
    commitCardPlay,
    soundOn,
  ]);

  const playableIds = useMemo(
    () => new Set(turn === 'player' && !roundOver ? playerHand.filter((c) => isPlayable(c)).map((c) => c.id) : []),
    [playerHand, turn, roundOver, isPlayable],
  );

  if (!open) return null;

  const theme = TABLE_STYLES[tableTheme];
  const suitMeta = SUIT_META[activeSuit];

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0b1311] text-white">
      {/* Header */}
      <header className="flex items-center justify-between gap-2 px-3 sm:px-5 py-2.5 bg-slate-950/90 border-b border-white/10 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/10"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold truncate">Matatu Cards</h2>
            <p className="text-[11px] text-white/60 truncate tabular-nums">
              You vs System · Round {roundNumber} · Goal {targetScore} pts (lowest wins)
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSoundOn((v) => !v)}
            aria-label="Toggle sound effects"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/10"
          >
            {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4 opacity-60" />}
          </button>
          <button
            type="button"
            onClick={() => setShowScores((v) => !v)}
            aria-label="Scoreboard"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/10"
          >
            <Trophy className="h-4 w-4 text-amber-300" />
          </button>
          <button
            type="button"
            onClick={() => setShowRules((v) => !v)}
            aria-label="Rules"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/10"
          >
            <BookOpen className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setShowSettings((v) => !v)}
            aria-label="Settings"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/10"
          >
            <SlidersHorizontal className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => startRound(true)}
            aria-label="Restart Match"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/10"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/10"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Felt Table */}
      <div className={`flex-1 flex flex-col justify-between bg-gradient-to-br ${theme.bg} p-3 sm:p-6 overflow-y-auto relative`}>
        {/* Score Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className={`inline-flex items-center gap-3 rounded-2xl bg-black/35 border ${theme.ring} px-3.5 py-2 text-xs tabular-nums`}>
            <span>
              System: <strong className="text-amber-300">{aiTotalScore}</strong> pts ({aiHand.length} cards)
            </span>
          </div>
          <div className={`inline-flex items-center gap-3 rounded-2xl bg-black/35 border ${theme.ring} px-3.5 py-2 text-xs tabular-nums`}>
            <span>
              You: <strong className="text-emerald-300">{playerTotalScore}</strong> pts ({playerHand.length} cards)
            </span>
          </div>
        </div>

        {/* AI Hand */}
        <div className="flex flex-col items-center gap-1.5 my-2">
          <p className="text-[11px] uppercase tracking-wider text-white/60 font-medium">
            System AI ({aiHand.length}) {turn === 'ai' && !roundOver ? '· Thinking…' : ''}
          </p>
          <div className="flex items-center justify-center -space-x-5 sm:-space-x-6 overflow-x-auto max-w-full px-4 py-1">
            {aiHand.slice(0, 12).map((c) => (
              <PlayingCard key={c.id} faceDown compact />
            ))}
            {aiHand.length > 12 && (
              <span className="ml-8 text-xs font-semibold bg-black/50 px-2.5 py-1 rounded-full">
                +{aiHand.length - 12}
              </span>
            )}
          </div>
        </div>

        {/* Center Play Pile */}
        <div className="flex flex-col items-center gap-3 my-2">
          <div className="flex items-center justify-center gap-5 sm:gap-8">
            <button
              type="button"
              onClick={handlePlayerDraw}
              disabled={turn !== 'player' || !!roundOver || awaitingSuitPick}
              className="group relative flex flex-col items-center gap-1.5 disabled:opacity-60"
            >
              <div className="relative">
                <PlayingCard faceDown />
                {pendingDraw > 0 && turn === 'player' && (
                  <span className="absolute -top-2 -right-2 rounded-full bg-rose-600 text-white text-xs font-bold px-2 py-0.5 shadow-lg animate-bounce tabular-nums">
                    +{pendingDraw}
                  </span>
                )}
              </div>
              <span className="text-[11px] font-medium text-white/85 bg-black/35 rounded-full px-3 py-0.5 inline-flex items-center gap-1">
                <Layers className="h-3 w-3" />
                {pendingDraw > 0 ? `Pick ${pendingDraw}` : `Draw (${deck.length})`}
              </span>
            </button>

            <div className="flex flex-col items-center gap-1.5">
              {topCard && <PlayingCard card={topCard} disabled />}
              <span className="text-[11px] font-medium bg-white/90 text-slate-900 rounded-full px-3 py-0.5 inline-flex items-center gap-1">
                Suit: <strong className={suitMeta.color}>{suitMeta.symbol} {suitMeta.label}</strong>
              </span>
            </div>
          </div>

          <div className="rounded-2xl bg-black/40 border border-white/15 px-4 py-2 text-center text-xs sm:text-sm font-medium max-w-lg">
            {statusMsg}
          </div>
        </div>

        {/* Player Hand */}
        <div className="flex flex-col items-center gap-2 mt-2">
          <p className="text-[11px] uppercase tracking-wider text-white/70 font-medium tabular-nums">
            Your Hand · {playerHand.length} cards · {handPoints(playerHand, enablePick3)} pts if caught
          </p>
          <div className="flex items-end justify-start sm:justify-center gap-1.5 sm:gap-2 overflow-x-auto max-w-full px-3 pt-3 pb-2">
            {playerHand.map((card) => (
              <PlayingCard
                key={card.id}
                card={card}
                highlight={playableIds.has(card.id)}
                disabled={turn !== 'player' || !!roundOver || awaitingSuitPick}
                onClick={() => handlePlayerCard(card)}
              />
            ))}
          </div>
        </div>

        {/* Suit Picker Dialog (Ace) */}
        {awaitingSuitPick && (
          <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/65 p-4">
            <div className="w-full max-w-xs rounded-3xl bg-white dark:bg-[#1a1d24] text-[#1f1f1f] dark:text-white p-5 space-y-4 shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-semibold">Choose Next Suit</h3>
                <button
                  type="button"
                  onClick={() => {
                    setAwaitingSuitPick(false);
                    setPendingAce(null);
                  }}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {SUITS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => handlePickSuit(s)}
                    className="flex flex-col items-center gap-1 rounded-2xl border border-slate-200 dark:border-slate-700 hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] py-4 transition-colors"
                  >
                    <span className={`text-3xl ${SUIT_META[s].color === 'text-rose-600' ? 'text-rose-600' : 'text-slate-900 dark:text-white'}`}>
                      {SUIT_META[s].symbol}
                    </span>
                    <span className="text-xs font-medium">{SUIT_META[s].label}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Round / Match Over Modal */}
        {roundOver && (
          <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/70 p-4">
            <div className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#1a1d24] text-[#1f1f1f] dark:text-white p-6 text-center space-y-4 shadow-2xl">
              <Trophy
                className={`h-10 w-10 mx-auto ${
                  roundOver.winner === 'player' ? 'text-amber-500' : 'text-slate-400'
                }`}
              />
              <div>
                <h3 className="font-display text-xl font-semibold">
                  {roundOver.matchOver
                    ? playerTotalScore < aiTotalScore
                      ? 'Champion! You Won the Match!'
                      : 'Match Over — System Wins'
                    : roundOver.winner === 'player'
                      ? 'MATATU! You Won the Round!'
                      : 'System Won the Round'}
                </h3>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                  You: <strong>{playerTotalScore}</strong> pts · System: <strong>{aiTotalScore}</strong> pts
                  {' '}(Goal: {targetScore})
                </p>
              </div>
              <div className="flex flex-col gap-2">
                {roundOver.matchOver ? (
                  <button
                    type="button"
                    onClick={() => startRound(true)}
                    className="w-full rounded-full bg-[var(--accent)] text-[var(--accent-fg)] py-2.5 text-sm font-medium"
                  >
                    Play New Match
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setRoundNumber((n) => n + 1);
                      startRound(false);
                    }}
                    className="w-full rounded-full bg-[var(--accent)] text-[var(--accent-fg)] py-2.5 text-sm font-medium"
                  >
                    Deal Round {roundNumber + 1}
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full rounded-full bg-slate-100 dark:bg-slate-800 py-2 text-xs font-medium"
                >
                  Close Game
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Settings Overlay */}
        {showSettings && (
          <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/70 p-4">
            <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#1a1d24] text-[#1f1f1f] dark:text-white p-5 space-y-4 shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-semibold">Matatu Settings</h3>
                <button
                  type="button"
                  onClick={() => setShowSettings(false)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="space-y-3 text-xs">
                <div>
                  <p className="font-medium text-slate-500 mb-1.5">System AI Difficulty</p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['easy', 'smart', 'master'] as Difficulty[]).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setDifficulty(d)}
                        className={`rounded-xl py-2 font-medium capitalize border ${
                          difficulty === d
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="font-medium text-slate-500 mb-1.5">Match Target Score</p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[50, 100, 150].map((pts) => (
                      <button
                        key={pts}
                        type="button"
                        onClick={() => setTargetScore(pts)}
                        className={`rounded-xl py-2 font-medium tabular-nums border ${
                          targetScore === pts
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {pts} pts
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="font-medium text-slate-500 mb-1.5">Table Theme</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(Object.keys(TABLE_STYLES) as TableTheme[]).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setTableTheme(t)}
                        className={`rounded-xl py-2 font-medium border ${
                          tableTheme === t
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-soft-fg)]'
                            : 'border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {TABLE_STYLES[t].label}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="flex items-center justify-between pt-1 cursor-pointer">
                  <span>3 = Pick 3 (Stackable Penalty)</span>
                  <input
                    type="checkbox"
                    checked={enablePick3}
                    onChange={(e) => setEnablePick3(e.target.checked)}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span>Include Jokers (Pick 4 · 50 pts)</span>
                  <input
                    type="checkbox"
                    checked={includeJokers}
                    onChange={(e) => setIncludeJokers(e.target.checked)}
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setShowSettings(false);
                    startRound(true);
                  }}
                  className="w-full rounded-full bg-[var(--accent)] text-[var(--accent-fg)] py-2.5 text-xs font-medium mt-2"
                >
                  Apply &amp; Start Fresh Match
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Rules Overlay */}
        {showRules && (
          <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/70 p-4">
            <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#1a1d24] text-[#1f1f1f] dark:text-white p-5 space-y-3 shadow-2xl max-h-[85vh] overflow-y-auto">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-semibold">How to Play Matatu</h3>
                <button
                  type="button"
                  onClick={() => setShowRules(false)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ul className="space-y-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                <li><strong>Goal:</strong> Play all your cards first to win the round. Whoever stays with cards adds their card points. First to reach {targetScore} pts loses!</li>
                <li><strong>Ace (A):</strong> Play anytime and choose the new suit (15 pts if left in hand).</li>
                <li><strong>2:</strong> Next player picks 2 cards (can stack another 2). Worth 20 pts.</li>
                <li><strong>3 (optional):</strong> Next player picks 3 cards (stackable). Worth 30 pts.</li>
                <li><strong>J or 8:</strong> Skip the opponent &amp; play again! (J = 10 pts, 8 = 8 pts).</li>
                <li><strong>7 (Cut):</strong> Match the suit or play another 7. Worth 7 pts.</li>
                <li><strong>Joker (optional):</strong> Wild Pick 4 penalty. Worth 50 pts.</li>
                <li><strong>Face cards:</strong> J, Q, K = 10 pts each. Number cards = face value.</li>
              </ul>
            </div>
          </div>
        )}

        {/* Scoreboard Overlay */}
        {showScores && (
          <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/70 p-4">
            <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#1a1d24] text-[#1f1f1f] dark:text-white p-5 space-y-4 shadow-2xl max-h-[85vh] overflow-y-auto">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-semibold">Scoreboard &amp; Lifetime Stats</h3>
                <button
                  type="button"
                  onClick={() => setShowScores(false)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center text-xs tabular-nums">
                <div className="rounded-2xl bg-slate-100 dark:bg-slate-800 p-3">
                  <p className="text-lg font-bold text-emerald-600 dark:text-emerald-400">{stats.wins}</p>
                  <p className="text-slate-500">Wins</p>
                </div>
                <div className="rounded-2xl bg-slate-100 dark:bg-slate-800 p-3">
                  <p className="text-lg font-bold text-rose-600 dark:text-rose-400">{stats.losses}</p>
                  <p className="text-slate-500">Losses</p>
                </div>
                <div className="rounded-2xl bg-slate-100 dark:bg-slate-800 p-3">
                  <p className="text-lg font-bold text-amber-500">{stats.bestStreak}</p>
                  <p className="text-slate-500">Best Streak</p>
                </div>
              </div>
              {roundHistory.length > 0 ? (
                <div className="space-y-1.5 text-xs tabular-nums">
                  {roundHistory.map((r) => (
                    <div
                      key={r.round}
                      className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2"
                    >
                      <span>
                        R{r.round} · <strong>{r.winner === 'player' ? 'You' : 'System'}</strong>
                      </span>
                      <span>
                        You {r.playerTotal} (+{r.playerAdded}) · Sys {r.aiTotal} (+{r.aiAdded})
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500 text-center py-2">No finished rounds in this match yet.</p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
