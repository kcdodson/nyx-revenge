import {
  useState,
  useEffect,
  useRef,
  useCallback,
  type PointerEvent,
  type MouseEvent,
  Fragment,
} from "react";

// Standalone dark theme matching the canvas kit's token shape.
const useGrokTheme = () => ({
  bg: { base: "#0f1016", elevated: "#171923" },
  text: {
    primary: "#f2f3f7",
    secondary: "#b8bcc8",
    tertiary: "#7d8291",
    onPrimary: "#0f1016",
  },
  border: { default: "#2c2f3b" },
  fill: { primary: "#f2f3f7", secondary: "#1e2130" },
});

type GameStatus = "idle" | "playing" | "gameover" | "ad";
type AttackKind = "fist" | "lightning";
type AttackPhase = "telegraph" | "locked" | "drop" | "impact" | "retreat";
type DeathReason = "squashed" | "zapped";
type FaceExpr = "stalk" | "rage" | "smug";
type AdKind = "rewarded_revive" | "interstitial";
type PacingRecipe =
  | "keep_alive"
  | "fail_streak_ease"
  | "flow_standard"
  | "loot_pressure"
  | "record_run_heat";

interface DirectorProfile {
  gamesPlayed: number;
  failStreak: number;
  adTolerance: number;
  interstitialsShown: number;
  revivesWatched: number;
  runsSinceInterstitial: number;
}

interface ActiveAd {
  kind: AdKind;
  duration: number;
  remaining: number;
  skippableAfter: number;
  tierLabel: string;
  simulatedEcpm: string;
  headline: string;
  subline: string;
  reason: string;
}

interface Roach {
  x: number;
  dir: 1 | -1;
  speed: number;
  dashTimer: number;
  invulnTimer: number;
  legPhase: number;
  squashX: number;
  squashY: number;
  alive: boolean;
  panicLevel: number;
}

interface Attack {
  id: number;
  kind: AttackKind;
  phase: AttackPhase;
  x: number;
  width: number;
  phaseTimer: number;
  telegraphDuration: number;
  lockDuration: number;
  y: number;
  hitChecked: boolean;
  baitAwarded: boolean;
  impactRing: number;
  seed: number;
  trap: boolean;
}

interface MoneyBag {
  x: number;
  bobPhase: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
}

interface FloatingText {
  x: number;
  y: number;
  vy: number;
  text: string;
  life: number;
  maxLife: number;
  color: string;
}

interface GameState {
  status: GameStatus;
  deathReason: DeathReason;
  score: number;
  bestScore: number;
  dodges: number;
  time: number;
  survivalTime: number;
  shakeTimer: number;
  shakeIntensity: number;
  flashTimer: number;
  gameOverCooldown: number;
  nextAttackTimer: number;
  nextAttackId: number;
  runAttacksSpawned: number;
  reviveUsed: boolean;
  activeRecipe: PacingRecipe;
  recipeToggle: number;
  faceRage: number;
  faceLookX: number;
  faceExpression: FaceExpr;
  expressionTimer: number;
  roach: Roach;
  attacks: Attack[];
  bag: MoneyBag;
  particles: Particle[];
  floats: FloatingText[];
}

const LOGICAL_WIDTH = 720;
const LOGICAL_HEIGHT = 460;
const GROUND_Y = 392;
const LW = 240;
const LH = 160;
const GROUND = 130;
const ARENA_L = 16;
const ARENA_R = LW - 16;
const BASE_ROACH_SPEED = 82;
const DASH_SPEED_MULT = 1.95;
const DASH_DURATION = 0.14;
const GRACE_PERIOD_RUNS = 2;

const INTRO_SEEN_KEY = "nyx_revenge_intro_seen_v1";
const INTRO_PANEL_SECONDS = 3.6;
const INTRO_END_SECONDS = 3.0;
const INTRO_CAPTIONS = [
  "All night, NYX could only think about one thing...",
  "HIS sandwich.",
  "Bagged. Labeled. Off-limits. ...GONE.",
  "Somebody touched it.",
  "Big. Mistake.",
  "NYX unleashed his fury.",
  "His curse tore the thief apart...",
  "...and rebuilt him as the lowest thing that crawls.",
];

function readIntroSeen(): boolean {
  try {
    return window.localStorage.getItem(INTRO_SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

function saveIntroSeen(): void {
  try {
    window.localStorage.setItem(INTRO_SEEN_KEY, "1");
  } catch {
    // The intro still works when storage is unavailable.
  }
}

interface IntroState {
  index: number;
  time: number;
  previous: number;
  previousTime: number;
  entered: boolean;
  waited: number;
}

const COMIC_FONT = "system-ui, -apple-system, sans-serif";

const DUMMY_AD_CREATIVES: Array<{ headline: string; subline: string }> = [
  {
    headline: "Turbo Money Bags™",
    subline: "Heavy burlap sacks stuffed with shiny gold coins.",
  },
  {
    headline: "Deluxe Roach Motel™",
    subline: "Five-star floorboard views. Zero checkout fee.",
  },
  {
    headline: "Storm-Proof Carapace Wax™",
    subline: "Guaranteed 2% better odds against lightning and fists.",
  },
];

const DEFAULT_DIRECTOR: DirectorProfile = {
  gamesPlayed: 0,
  failStreak: 0,
  adTolerance: 10,
  interstitialsShown: 0,
  revivesWatched: 0,
  runsSinceInterstitial: 0,
};

function readDirectorProfile(): DirectorProfile {
  try {
    const raw = window.localStorage.getItem("roach_panic_director_v1");
    if (!raw) return { ...DEFAULT_DIRECTOR };
    const parsed = JSON.parse(raw) as Partial<DirectorProfile>;
    return {
      gamesPlayed:
        typeof parsed.gamesPlayed === "number" ? parsed.gamesPlayed : 0,
      failStreak: typeof parsed.failStreak === "number" ? parsed.failStreak : 0,
      adTolerance:
        typeof parsed.adTolerance === "number" ? parsed.adTolerance : 10,
      interstitialsShown:
        typeof parsed.interstitialsShown === "number"
          ? parsed.interstitialsShown
          : 0,
      revivesWatched:
        typeof parsed.revivesWatched === "number" ? parsed.revivesWatched : 0,
      runsSinceInterstitial:
        typeof parsed.runsSinceInterstitial === "number"
          ? parsed.runsSinceInterstitial
          : 0,
    };
  } catch {
    return { ...DEFAULT_DIRECTOR };
  }
}

function saveDirectorProfile(profile: DirectorProfile): void {
  try {
    window.localStorage.setItem(
      "roach_panic_director_v1",
      JSON.stringify(profile)
    );
  } catch {
    // Ignore storage errors
  }
}

function formatRecipeName(recipe: PacingRecipe): string {
  switch (recipe) {
    case "keep_alive":
      return "Keep-Alive Warmup";
    case "fail_streak_ease":
      return "Fail-Streak Ease";
    case "loot_pressure":
      return "Loot Bait Pressure";
    case "record_run_heat":
      return "Record-Run Heat";
    default:
      return "Flow Standard";
  }
}

function readBestScore(): number {
  try {
    const raw = window.localStorage.getItem("roach_panic_best_v1");
    const parsed = raw ? parseInt(raw, 10) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function saveBestScore(value: number): void {
  try {
    window.localStorage.setItem("roach_panic_best_v1", String(Math.floor(value)));
  } catch {
    // Ignore storage errors
  }
}

function pickBagX(avoidX: number): number {
  for (let i = 0; i < 8; i++) {
    const candidate = ARENA_L + 14 + Math.random() * (ARENA_R - ARENA_L - 28);
    if (Math.abs(candidate - avoidX) > 56) {
      return candidate;
    }
  }
  return avoidX > LW * 0.5 ? ARENA_L + 24 : ARENA_R - 24;
}

function createInitialState(best: number, status: GameStatus): GameState {
  return {
    status,
    deathReason: "squashed",
    score: 0,
    bestScore: best,
    dodges: 0,
    time: 0,
    survivalTime: 0,
    shakeTimer: 0,
    shakeIntensity: 0,
    flashTimer: 0,
    gameOverCooldown: 0,
    nextAttackTimer: 0.9,
    nextAttackId: 1,
    runAttacksSpawned: 0,
    reviveUsed: false,
    activeRecipe: "keep_alive",
    recipeToggle: 0,
    faceRage: 0,
    faceLookX: LW * 0.5,
    faceExpression: "stalk",
    expressionTimer: 0,
    roach: {
      x: LW * 0.5,
      dir: 1,
      speed: BASE_ROACH_SPEED,
      dashTimer: 0,
      invulnTimer: 0,
      legPhase: 0,
      squashX: 1,
      squashY: 1,
      alive: true,
      panicLevel: 0,
    },
    attacks: [],
    bag: {
      x: ARENA_R - 30,
      bobPhase: 0,
    },
    particles: [],
    floats: [],
  };
}

function createAudioEngine() {
  let ctx: AudioContext | null = null;
  let muted = false;
  let noiseBuf: AudioBuffer | null = null;

  const ensureCtx = (): AudioContext | null => {
    if (muted) return null;
    if (!ctx && typeof window !== "undefined") {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtor) {
        ctx = new AudioCtor();
      }
    }
    if (ctx && ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx;
  };

  const tone = (
    c: AudioContext,
    type: OscillatorType,
    f0: number,
    f1: number,
    start: number,
    dur: number,
    vol: number
  ) => {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, start);
    if (f1 !== f0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), start + dur);
    }
    gain.gain.setValueAtTime(vol, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  };

  const noise = (
    c: AudioContext,
    start: number,
    dur: number,
    vol: number,
    cutoff0: number,
    cutoff1: number
  ) => {
    if (!noiseBuf) {
      noiseBuf = c.createBuffer(1, Math.floor(c.sampleRate * 1.2), c.sampleRate);
      const data = noiseBuf.getChannelData(0);
      let v = 0;
      for (let i = 0; i < data.length; i++) {
        if (i % 3 === 0) v = Math.random() * 2 - 1;
        data[i] = v;
      }
    }
    const src = c.createBufferSource();
    src.buffer = noiseBuf;
    const filter = c.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(cutoff0, start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(40, cutoff1), start + dur);
    const gain = c.createGain();
    gain.gain.setValueAtTime(vol, start);
    gain.gain.exponentialRampToValueAtTime(0.001, start + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(c.destination);
    src.start(start);
    src.stop(start + dur + 0.02);
  };

  const playFlip = () => {
    const c = ensureCtx();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.065);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.08);
  };

  const playFist = () => {
    const c = ensureCtx();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(120, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.18);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.2);
  };

  const playCharge = (dur: number) => {
    const c = ensureCtx();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const lfo = c.createOscillator();
    const lfoGain = c.createGain();
    const gain = c.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(180, now);
    osc.frequency.exponentialRampToValueAtTime(900, now + dur);
    lfo.type = "square";
    lfo.frequency.setValueAtTime(28, now);
    lfoGain.gain.setValueAtTime(30, now);
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.05, now + dur * 0.8);
    gain.gain.linearRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    lfo.start(now);
    osc.stop(now + dur + 0.02);
    lfo.stop(now + dur + 0.02);
  };

  const playZap = () => {
    const c = ensureCtx();
    if (!c) return;
    const now = c.currentTime;
    noise(c, now, 0.08, 0.32, 9000, 3000);
    noise(c, now + 0.04, 0.55, 0.3, 1400, 80);
    tone(c, "square", 1400, 90, now, 0.12, 0.08);
    tone(c, "triangle", 70, 28, now + 0.05, 0.5, 0.2);
  };

  const playBag = () => {
    const c = ensureCtx();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(680, now);
    osc.frequency.setValueAtTime(920, now + 0.05);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  };

  const playLose = () => {
    const c = ensureCtx();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.26);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.29);
  };

  return {
    unlock: () => { ensureCtx(); },
    whenReady: (fn: () => void) => {
      if (muted || !ctx) return;
      if (ctx.state === "running") {
        fn();
        return;
      }
      const c = ctx;
      const requested = performance.now();
      c.resume().then(() => {
        if (!muted && c.state === "running" && performance.now() - requested < 500) fn();
      }).catch(() => {});
    },
    setMuted: (m: boolean) => {
      muted = m;
    },
    playFlip,
    playFist,
    playCharge,
    playZap,
    playBag,
    playLose,
  };
}

// Deterministic pseudo-random for jagged bolts / flicker
function hashRand(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export default function App() {
  const theme = useGrokTheme();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const artHostRef = useRef<HTMLDivElement | null>(null);
  const tintCacheRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const audioRef = useRef(createAudioEngine());
  const stateRef = useRef<GameState>(createInitialState(0, "idle"));
  const directorRef = useRef<DirectorProfile>({ ...DEFAULT_DIRECTOR });

  const [hudScore, setHudScore] = useState<number>(0);
  const [hudBest, setHudBest] = useState<number>(0);
  const [hudDodges, setHudDodges] = useState<number>(0);
  const [status, setStatus] = useState<GameStatus>("idle");
  const [muted, setMuted] = useState<boolean>(false);
  const [director, setDirector] = useState<DirectorProfile>({ ...DEFAULT_DIRECTOR });
  const [activeAd, setActiveAd] = useState<ActiveAd | null>(null);
  const [activeRecipe, setActiveRecipe] = useState<PacingRecipe>("keep_alive");
  const [canRevive, setCanRevive] = useState<boolean>(false);
  const [nearRecord, setNearRecord] = useState<boolean>(false);
  const [showDirector, setShowDirector] = useState<boolean>(false);

  const updateDirector = useCallback((next: DirectorProfile) => {
    directorRef.current = next;
    saveDirectorProfile(next);
    setDirector(next);
  }, []);

  useEffect(() => {
    const saved = readBestScore();
    stateRef.current.bestScore = saved;
    setHudBest(saved);
    const savedDir = readDirectorProfile();
    directorRef.current = savedDir;
    setDirector(savedDir);
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prev: boolean) => {
      const next = !prev;
      audioRef.current.setMuted(next);
      return next;
    });
  }, []);

  const spawnBurst = useCallback(
    (g: GameState, x: number, y: number, count: number, color: string) => {
      for (let i = 0; i < count; i++) {
        const angle = -Math.PI * Math.random();
        const speed = 25 + Math.random() * 65;
        g.particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 12,
          size: 1 + Math.floor(Math.random() * 2),
          life: 0,
          maxLife: 0.26 + Math.random() * 0.26,
          color,
        });
      }
    },
    []
  );

  const startNewRun = useCallback(() => {
    const best = Math.max(stateRef.current.bestScore, readBestScore());
    const fresh = createInitialState(best, "playing");
    stateRef.current = fresh;
    setActiveAd(null);
    setCanRevive(false);
    setNearRecord(false);
    setActiveRecipe("keep_alive");
    setStatus("playing");
    setHudScore(0);
    setHudDodges(0);
    setHudBest(best);
  }, []);

  const resumeAfterRevive = useCallback(() => {
    const g = stateRef.current;
    g.reviveUsed = true;
    g.attacks = [];
    g.roach.alive = true;
    g.roach.x = LW * 0.5;
    g.roach.invulnTimer = 1.8;
    g.nextAttackTimer = 1.1;
    g.faceExpression = "rage";
    g.expressionTimer = 0.9;
    g.status = "playing";
    g.floats.push({
      x: LW * 0.5,
      y: GROUND - 30,
      vy: -12,
      text: "REVIVED! SHIELD ON",
      life: 0,
      maxLife: 1.1,
      color: "#5ce1ff",
    });
    audioRef.current.playBag();
    setActiveAd(null);
    setCanRevive(false);
    setStatus("playing");
  }, []);

  const startRewardedReviveAd = useCallback(() => {
    const g = stateRef.current;
    if (g.status !== "gameover" || g.reviveUsed) return;
    const d = directorRef.current;
    const isRecordRun = g.bestScore > 0 && g.score >= g.bestScore * 0.8;
    const creative =
      DUMMY_AD_CREATIVES[
        (d.revivesWatched + d.gamesPlayed) % DUMMY_AD_CREATIVES.length
      ];
    g.status = "ad";
    setStatus("ad");
    setActiveAd({
      kind: "rewarded_revive",
      duration: 5,
      remaining: 5,
      skippableAfter: 5,
      tierLabel: isRecordRun
        ? "Best eCPM • Record-Run Revive"
        : "Rewarded Revive Slot (1/run)",
      simulatedEcpm: isRecordRun ? "$38.40" : "$24.80",
      headline: creative.headline,
      subline: creative.subline,
      reason: isRecordRun
        ? "High-intent revive near your personal best."
        : "Scarcity-capped at 1 rewarded revive per run.",
    });
  }, []);

  const requestRetryWithAdDirector = useCallback(() => {
    const g = stateRef.current;
    const prev = directorRef.current;
    const nextGamesPlayed = prev.gamesPlayed + 1;
    const strongRun =
      g.score >= 120 || (g.bestScore > 0 && g.score >= g.bestScore * 0.85);
    const nextFailStreak = strongRun ? 0 : prev.failStreak + 1;
    const nextRunsSince = prev.runsSinceInterstitial + 1;

    const updated: DirectorProfile = {
      ...prev,
      gamesPlayed: nextGamesPlayed,
      failStreak: nextFailStreak,
      runsSinceInterstitial: nextRunsSince,
    };

    // Habit-first gating: zero interstitials during the first GRACE_PERIOD_RUNS runs
    const inGracePeriod = nextGamesPlayed <= GRACE_PERIOD_RUNS;
    const cadenceReady =
      nextRunsSince >= 2 || (g.survivalTime >= 18 && prev.adTolerance >= 6);

    if (!inGracePeriod && cadenceReady) {
      const isRecordRun = g.bestScore > 0 && g.score >= g.bestScore * 0.8;
      const lowTolerance = prev.adTolerance < 5;
      const creative =
        DUMMY_AD_CREATIVES[
          (prev.interstitialsShown + nextGamesPlayed) %
            DUMMY_AD_CREATIVES.length
        ];
      updateDirector({
        ...updated,
        interstitialsShown: prev.interstitialsShown + 1,
        runsSinceInterstitial: 0,
      });
      g.status = "ad";
      setStatus("ad");
      setActiveAd({
        kind: "interstitial",
        duration: 5,
        remaining: 5,
        skippableAfter: 2,
        tierLabel: isRecordRun
          ? "Best eCPM • Record-Run Slot"
          : lowTolerance
            ? "Light Network (Low Tolerance)"
            : "Standard Interstitial Slot",
        simulatedEcpm: isRecordRun
          ? "$31.50"
          : lowTolerance
            ? "$9.40"
            : "$18.60",
        headline: creative.headline,
        subline: creative.subline,
        reason: isRecordRun
          ? "Between-round break after a record-pace run."
          : lowTolerance
            ? "Ad tolerance dipped—serving a lighter network slot."
            : "Between-round interstitial after habit grace period.",
      });
      return;
    }

    updateDirector(updated);
    startNewRun();
  }, [startNewRun, updateDirector]);

  const finishActiveAd = useCallback(
    (skippedEarly: boolean) => {
      setActiveAd((current: ActiveAd | null) => {
        if (!current) return null;
        const prev = directorRef.current;
        if (current.kind === "rewarded_revive") {
          updateDirector({
            ...prev,
            revivesWatched: prev.revivesWatched + 1,
            adTolerance: Math.min(20, prev.adTolerance + 1),
          });
          resumeAfterRevive();
        } else {
          const delta = skippedEarly ? -2 : 1;
          updateDirector({
            ...prev,
            adTolerance: Math.max(-5, Math.min(20, prev.adTolerance + delta)),
          });
          startNewRun();
        }
        return null;
      });
    },
    [resumeAfterRevive, startNewRun, updateDirector]
  );

  // Tick the 5-second dummy ad countdown
  useEffect(() => {
    if (!activeAd) return;
    const interval = window.setInterval(() => {
      setActiveAd((prev: ActiveAd | null) => {
        if (!prev) return null;
        const nextRemaining = Math.max(0, Number((prev.remaining - 0.1).toFixed(1)));
        if (nextRemaining <= 0) {
          window.clearInterval(interval);
          window.setTimeout(() => {
            finishActiveAd(false);
          }, 0);
          return { ...prev, remaining: 0 };
        }
        return { ...prev, remaining: nextRemaining };
      });
    }, 100);
    return () => window.clearInterval(interval);
  }, [activeAd !== null, finishActiveAd]);

  const [initialIntro] = useState<number>(() => (readIntroSeen() ? -1 : 0));
  const [introStep, setIntroStep] = useState<number>(initialIntro);
  const introRef = useRef<IntroState>({
    index: initialIntro,
    time: 0,
    previous: -1,
    previousTime: 0,
    entered: false,
    waited: 0,
  });

  const finishIntro = useCallback(() => {
    if (introRef.current.index < 0) return;
    introRef.current.index = -1;
    saveIntroSeen();
    setIntroStep(-1);
  }, []);

  const advanceIntro = useCallback(() => {
    const intro = introRef.current;
    if (intro.index < 0) return;
    if (intro.index >= INTRO_CAPTIONS.length) {
      finishIntro();
      return;
    }
    intro.previous = intro.index;
    intro.previousTime = intro.time;
    intro.index += 1;
    intro.time = 0;
    intro.entered = false;
    intro.waited = 0;
    setIntroStep(intro.index);
  }, [finishIntro]);

  const replayIntro = useCallback(() => {
    if (stateRef.current.status !== "idle") return;
    audioRef.current.unlock();
    introRef.current = { index: 0, time: 0, previous: -1, previousTime: 0, entered: false, waited: 0 };
    setIntroStep(0);
  }, []);

  useEffect(() => {
    const unlock = () => {
      if (introRef.current.index >= 0) audioRef.current.unlock();
    };
    window.addEventListener("pointerdown", unlock, true);
    window.addEventListener("touchend", unlock, true);
    window.addEventListener("keydown", unlock, true);
    return () => {
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("touchend", unlock, true);
      window.removeEventListener("keydown", unlock, true);
    };
  }, []);

  const handleActionPress = useCallback(() => {
    if (introRef.current.index >= 0) {
      advanceIntro();
      return;
    }
    const g = stateRef.current;
    if (g.status === "ad") {
      return;
    }

    if (g.status === "idle") {
      startNewRun();
      audioRef.current.playFlip();
      return;
    }

    if (g.status === "gameover") {
      if (g.gameOverCooldown <= 0) {
        requestRetryWithAdDirector();
      }
      return;
    }

    if (g.status === "playing") {
      const r = g.roach;
      r.dir = r.dir === 1 ? -1 : 1;
      r.dashTimer = DASH_DURATION;
      r.squashX = 1.28;
      r.squashY = 0.8;
      audioRef.current.playFlip();
      spawnBurst(g, r.x - r.dir * 4, GROUND, 6, "#d8c8a8");
    }
  }, [advanceIntro, requestRetryWithAdDirector, spawnBurst, startNewRun]);

  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (introRef.current.index >= 0 && (e.code === "Escape" || e.code === "ArrowRight" || e.code === "Enter")) {
        if (e.target instanceof HTMLButtonElement && e.code === "Enter") return;
        e.preventDefault();
        if (!e.repeat) {
          if (e.code === "Escape") finishIntro();
          else advanceIntro();
        }
      } else if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
        e.preventDefault();
        if (!e.repeat) {
          handleActionPress();
        }
      } else if (e.code === "KeyM") {
        toggleMute();
      }
    };

    window.addEventListener("keydown", onKeyDown, { passive: false });
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleActionPress, toggleMute, finishIntro, advanceIntro]);

  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();
    let hudSyncAccum = 0;

    const widthFor = (kind: AttackKind) => (kind === "fist" ? 32 : 22);

    const makeAttack = (
      g: GameState,
      kind: AttackKind,
      x: number,
      telegraphDuration: number,
      lockDuration: number,
      trap: boolean
    ): Attack => {
      const width = widthFor(kind);
      const clampedX = Math.max(
        ARENA_L + width * 0.5,
        Math.min(ARENA_R - width * 0.5, x)
      );
      return {
        id: g.nextAttackId++,
        kind,
        phase: "telegraph",
        x: clampedX,
        width,
        phaseTimer: telegraphDuration,
        telegraphDuration,
        lockDuration,
        y: -60,
        hitChecked: false,
        baitAwarded: false,
        impactRing: 0,
        seed: Math.random() * 1000,
        trap,
      };
    };

    // Block Blast-style Ad & Pacing Director: choreographs Fists + Lightning
    const spawnAttack = (g: GameState) => {
      const intensity = Math.min(1, g.survivalTime / 45);
      const dirProfile = directorRef.current;

      let recipe: PacingRecipe = "flow_standard";
      if (g.runAttacksSpawned < 2) {
        recipe = "keep_alive";
      } else if (dirProfile.failStreak >= 2 && g.survivalTime < 22) {
        recipe = "fail_streak_ease";
      } else if (g.bestScore > 0 && g.score >= g.bestScore * 0.8) {
        recipe = "record_run_heat";
      } else if (Math.abs(g.roach.x - g.bag.x) < 32) {
        recipe = "loot_pressure";
      }
      g.activeRecipe = recipe;
      g.runAttacksSpawned += 1;
      g.recipeToggle += 1;

      let telegraphBonus = 0;
      let lockBonus = 0;
      if (recipe === "keep_alive") {
        telegraphBonus = 0.2;
        lockBonus = 0.08;
      } else if (recipe === "fail_streak_ease") {
        telegraphBonus = 0.13;
        lockBonus = 0.06;
      } else if (recipe === "record_run_heat") {
        telegraphBonus = -0.05;
        lockBonus = -0.02;
      }

      const telegraphDuration = Math.max(
        0.28,
        0.62 - intensity * 0.24 + telegraphBonus
      );
      const lockDuration = Math.max(
        0.19,
        0.34 - intensity * 0.11 + lockBonus
      );

      const roll = Math.random();
      const alt: AttackKind = g.recipeToggle % 2 === 0 ? "lightning" : "fist";
      let trap = false;
      let kind: AttackKind = "fist";

      if (recipe === "keep_alive") {
        // Gentle single hazards, mostly fists, to teach the rhythm
        kind = roll < 0.75 ? "fist" : "lightning";
      } else if (recipe === "fail_streak_ease") {
        // Ease off: single hazards, alternating types
        kind = alt;
      } else if (recipe === "loot_pressure") {
        // Strike the money bag bait: lightning zaps the loot lane often
        kind = roll < 0.6 ? "lightning" : "fist";
        trap = roll > 0.7;
      } else if (recipe === "record_run_heat") {
        trap = roll < 0.45;
        kind = alt;
      } else {
        trap = roll < 0.25;
        kind = roll < 0.6 ? "fist" : "lightning";
      }

      // Don't stack a trap on top of hazards still winding up
      const busy = g.attacks.some(
        (a: Attack) => a.phase === "telegraph" || a.phase === "locked"
      );
      if (busy) trap = false;

      const target =
        recipe === "loot_pressure" && Math.random() < 0.5
          ? g.bag.x
          : g.roach.x;

      let hasLightning = false;
      let chargeDur = telegraphDuration + lockDuration;
      if (trap) {
        // Alternating fist + lightning trap with a guaranteed escape lane between them
        const first: AttackKind = alt;
        const second: AttackKind = alt === "fist" ? "lightning" : "fist";
        const sep = 80;
        const cx = Math.max(
          ARENA_L + sep * 0.5 + 4,
          Math.min(ARENA_R - sep * 0.5 - 4, target)
        );
        const a1 = makeAttack(g, first, cx - sep * 0.5, telegraphDuration + 0.14, lockDuration + 0.06, true);
        const a2 = makeAttack(g, second, cx + sep * 0.5, telegraphDuration + 0.14, lockDuration + 0.06, true);
        g.attacks.push(a1, a2);
        hasLightning = true;
        chargeDur = telegraphDuration + lockDuration + 0.2;
      } else {
        const a = makeAttack(g, kind, target, telegraphDuration, lockDuration, false);
        g.attacks.push(a);
        hasLightning = kind === "lightning";
      }
      if (hasLightning) {
        audioRef.current.playCharge(chargeDur);
      }

      g.faceExpression = "rage";
      g.expressionTimer = telegraphDuration + lockDuration + 0.25;
      g.faceRage = Math.max(g.faceRage, 0.65);
    };

    const updateParticlesAndFloats = (g: GameState, dt: number) => {
      for (let i = g.particles.length - 1; i >= 0; i--) {
        const p = g.particles[i];
        p.life += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 210 * dt;
        if (p.life >= p.maxLife) {
          g.particles.splice(i, 1);
        }
      }
      for (let i = g.floats.length - 1; i >= 0; i--) {
        const f = g.floats[i];
        f.life += dt;
        f.y += f.vy * dt;
        if (f.life >= f.maxLife) {
          g.floats.splice(i, 1);
        }
      }
    };

    const endRun = (g: GameState, reason: DeathReason) => {
      const r = g.roach;
      r.alive = false;
      g.status = "gameover";
      g.deathReason = reason;
      g.faceExpression = "smug";
      g.expressionTimer = 99;
      g.gameOverCooldown = 0.4;
      g.shakeTimer = 0.26;
      g.shakeIntensity = 4;
      audioRef.current.playLose();
      if (reason === "squashed") {
        spawnBurst(g, r.x, GROUND - 3, 18, "#8a4a1e");
        spawnBurst(g, r.x, GROUND - 3, 10, "#f8d848");
      } else {
        spawnBurst(g, r.x, GROUND - 10, 16, "#7df9ff");
        spawnBurst(g, r.x, GROUND - 10, 10, "#ffffff");
      }
      const wasNearRecord = g.bestScore > 0 && g.score >= g.bestScore * 0.7;
      if (g.score > g.bestScore) {
        g.bestScore = g.score;
        saveBestScore(g.bestScore);
      }
      setCanRevive(!g.reviveUsed);
      setNearRecord(wasNearRecord || g.score >= 60);
      setStatus("gameover");
      setHudScore(g.score);
      setHudBest(g.bestScore);
    };

    const update = (dt: number) => {
      const g = stateRef.current;
      g.time += dt;

      if (g.shakeTimer > 0) {
        g.shakeTimer = Math.max(0, g.shakeTimer - dt);
      }
      if (g.flashTimer > 0) {
        g.flashTimer = Math.max(0, g.flashTimer - dt);
      }

      if (g.status === "idle") {
        const r = g.roach;
        r.legPhase += dt * 24;
        r.x += r.dir * 45 * dt;
        if (r.x > LW * 0.5 + 44) r.dir = -1;
        if (r.x < LW * 0.5 - 44) r.dir = 1;
        g.faceLookX += (r.x - g.faceLookX) * Math.min(1, dt * 6);
        g.bag.bobPhase += dt * 4.5;
        return;
      }

      if (g.status === "ad") {
        return;
      }

      if (g.status === "gameover") {
        g.gameOverCooldown = Math.max(0, g.gameOverCooldown - dt);
        for (let i = g.attacks.length - 1; i >= 0; i--) {
          const a = g.attacks[i];
          if (a.impactRing > 0) a.impactRing = Math.max(0, a.impactRing - dt * 2.8);
          if (a.kind === "fist" && a.phase === "retreat") {
            a.y -= 300 * dt;
            if (a.y < -80) g.attacks.splice(i, 1);
          } else if (a.kind === "fist" && a.phase === "impact") {
            a.phaseTimer -= dt;
            if (a.phaseTimer <= 0) a.phase = "retreat";
          } else if (a.kind === "lightning" && (a.phase === "impact" || a.phase === "retreat")) {
            a.phaseTimer -= dt;
            if (a.phaseTimer <= -0.3) g.attacks.splice(i, 1);
          }
        }
        updateParticlesAndFloats(g, dt);
        return;
      }

      g.survivalTime += dt;
      g.bag.bobPhase += dt * 5;
      g.faceRage = Math.max(0, g.faceRage - dt * 1.15);
      if (g.expressionTimer > 0) {
        g.expressionTimer = Math.max(0, g.expressionTimer - dt);
        if (g.expressionTimer === 0) {
          g.faceExpression = "stalk";
        }
      }

      const r = g.roach;
      const intensity = Math.min(1, g.survivalTime / 50);
      r.speed = BASE_ROACH_SPEED + intensity * 42;
      if (r.dashTimer > 0) {
        r.dashTimer = Math.max(0, r.dashTimer - dt);
      }
      if (r.invulnTimer > 0) {
        r.invulnTimer = Math.max(0, r.invulnTimer - dt);
      }
      const moveSpeed = r.dashTimer > 0 ? r.speed * DASH_SPEED_MULT : r.speed;
      r.x += r.dir * moveSpeed * dt;
      r.legPhase += dt * (r.dashTimer > 0 ? 48 : 30 + intensity * 12);
      r.squashX += (1 - r.squashX) * Math.min(1, dt * 14);
      r.squashY += (1 - r.squashY) * Math.min(1, dt * 14);

      if (r.x <= ARENA_L) {
        r.x = ARENA_L;
        r.dir = 1;
        r.squashX = 0.8;
        r.squashY = 1.2;
      } else if (r.x >= ARENA_R) {
        r.x = ARENA_R;
        r.dir = -1;
        r.squashX = 0.8;
        r.squashY = 1.2;
      }

      // NYX's face follows the bug across the back wall
      g.faceLookX += (r.x - g.faceLookX) * Math.min(1, dt * 5);

      // Money bag pickup (NYX fumes when the bug steals loot)
      if (Math.abs(r.x - g.bag.x) < 10) {
        g.score += 40;
        audioRef.current.playBag();
        spawnBurst(g, g.bag.x, GROUND - 5, 10, "#f8d848");
        spawnBurst(g, g.bag.x, GROUND - 6, 6, "#fff4a0");
        spawnBurst(g, g.bag.x, GROUND - 6, 4, "#ffffff");
        g.floats.push({
          x: g.bag.x,
          y: GROUND - 16,
          vy: -15,
          text: "+40 MONEY BAG!",
          life: 0,
          maxLife: 0.75,
          color: "#f8d848",
        });
        g.bag.x = pickBagX(r.x);
        g.faceExpression = "rage";
        g.expressionTimer = Math.max(g.expressionTimer, 0.6);
        g.faceRage = 1;
      }

      g.nextAttackTimer -= dt;
      if (g.nextAttackTimer <= 0) {
        spawnAttack(g);
        const minCooldown = Math.max(0.45, 1.05 - intensity * 0.52);
        const maxCooldown = Math.max(0.75, 1.55 - intensity * 0.65);
        g.nextAttackTimer =
          minCooldown + Math.random() * Math.max(0.15, maxCooldown - minCooldown);
      }

      let dangerNear = false;
      for (let i = g.attacks.length - 1; i >= 0; i--) {
        const a = g.attacks[i];
        if (a.impactRing > 0) {
          a.impactRing = Math.max(0, a.impactRing - dt * 2.8);
        }

        const inZone = Math.abs(r.x - a.x) < a.width * 0.5 + 5;
        if (
          inZone &&
          (a.phase === "telegraph" || a.phase === "locked" || a.phase === "drop")
        ) {
          dangerNear = true;
        }

        if (a.phase === "telegraph") {
          // Track the roach loosely during telegraph so the player can BAIT NYX!
          // Trap pairs stay put so their escape lane is guaranteed.
          if (!a.trap) {
            const trackRate = a.kind === "lightning" ? 2.6 : 3.2;
            const targetX = Math.max(
              ARENA_L + a.width * 0.5,
              Math.min(ARENA_R - a.width * 0.5, r.x)
            );
            a.x += (targetX - a.x) * Math.min(1, dt * trackRate);
          }
          a.phaseTimer -= dt;
          if (a.phaseTimer <= 0) {
            a.phase = "locked";
            a.phaseTimer = a.lockDuration;
          }
        } else if (a.phase === "locked") {
          a.phaseTimer -= dt;
          if (a.phaseTimer <= 0) {
            a.phase = "drop";
            a.phaseTimer = a.kind === "fist" ? 0.11 : 0.05;
            if (a.kind === "fist") {
              g.faceExpression = "rage";
              g.expressionTimer = Math.max(g.expressionTimer, 0.2);
            }
          }
        } else if (a.phase === "drop") {
          a.phaseTimer -= dt;
          if (a.kind === "fist") {
            const t = 1 - Math.max(0, a.phaseTimer / 0.11);
            const eased = t * t * t;
            a.y = -60 + (GROUND + 60) * eased;
          }

          if (a.phaseTimer <= 0) {
            a.y = GROUND;
            a.phase = "impact";
            a.phaseTimer = a.kind === "fist" ? 0.24 : 0.25;
            a.impactRing = 1;
            g.faceRage = 1;
            if (a.kind === "fist") {
              audioRef.current.playFist();
              g.shakeTimer = 0.18;
              g.shakeIntensity = 3;
              spawnBurst(g, a.x, GROUND, 14, "#b8a888");
            } else {
              audioRef.current.playZap();
              g.shakeTimer = 0.2;
              g.shakeIntensity = 3.5;
              g.flashTimer = 0.16;
              g.faceExpression = "rage";
              g.expressionTimer = Math.max(g.expressionTimer, 0.5);
              spawnBurst(g, a.x, GROUND, 14, "#7df9ff");
            }

            const halfHit = a.width * 0.44;
            if (r.invulnTimer <= 0 && Math.abs(r.x - a.x) < halfHit) {
              endRun(g, a.kind === "fist" ? "squashed" : "zapped");
              return;
            } else {
              g.dodges += 1;
              g.score += 20;
              const edgeGap = Math.abs(r.x - a.x) - halfHit;
              if (edgeGap < 15) {
                // close-call dodge: NYX rages
                g.faceExpression = "rage";
                g.expressionTimer = 0.5;
                g.faceRage = 1;
                if (!a.baitAwarded) {
                  a.baitAwarded = true;
                  g.score += 35;
                  g.floats.push({
                    x: r.x,
                    y: GROUND - 24,
                    vy: -15,
                    text: "BAITED! +35",
                    life: 0,
                    maxLife: 0.85,
                    color: "#ff9838",
                  });
                }
              }
            }
          }
        } else if (a.phase === "impact") {
          a.phaseTimer -= dt;
          if (a.phaseTimer <= 0) {
            a.phase = "retreat";
            a.phaseTimer = 0.28;
          }
        } else {
          a.phaseTimer -= dt;
          if (a.kind === "fist") {
            a.y -= 300 * dt;
            if (a.phaseTimer <= 0 || a.y < -80) {
              g.attacks.splice(i, 1);
            }
          } else if (a.phaseTimer <= 0) {
            g.attacks.splice(i, 1);
          }
        }
      }

      const targetPanic = dangerNear ? 1 : 0;
      r.panicLevel += (targetPanic - r.panicLevel) * Math.min(1, dt * 11);

      updateParticlesAndFloats(g, dt);

      hudSyncAccum += dt;
      if (hudSyncAccum >= 0.08) {
        hudSyncAccum = 0;
        setHudScore(g.score);
        setHudDodges(g.dodges);
        setActiveRecipe(g.activeRecipe);
      }
    };

    const getArt = (name: string): HTMLImageElement | null => {
      const host = artHostRef.current;
      if (!host) return null;
      const imgs = host.querySelectorAll("img");
      let best: HTMLImageElement | null = null;
      for (let i = 0; i < imgs.length; i++) {
        const img = imgs[i];
        if (img.alt === name && img.complete && img.naturalWidth > 16) {
          if (!best || img.naturalWidth > best.naturalWidth) best = img;
        }
      }
      return best;
    };

    const tint = (img: HTMLImageElement, color: string): HTMLCanvasElement => {
      const key = img.alt + "|" + color;
      const cached = tintCacheRef.current.get(key);
      if (cached) return cached;
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const t = c.getContext("2d");
      if (t) {
        t.drawImage(img, 0, 0);
        t.globalCompositeOperation = "source-in";
        t.fillStyle = color;
        t.fillRect(0, 0, c.width, c.height);
      }
      tintCacheRef.current.set(key, c);
      return c;
    };

    const sparkle = (ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(x, y - size);
      ctx.quadraticCurveTo(x + size * 0.2, y - size * 0.2, x + size, y);
      ctx.quadraticCurveTo(x + size * 0.2, y + size * 0.2, x, y + size);
      ctx.quadraticCurveTo(x - size * 0.2, y + size * 0.2, x - size, y);
      ctx.quadraticCurveTo(x - size * 0.2, y - size * 0.2, x, y - size);
      ctx.closePath();
      ctx.fill();
    };

    const drawStageAndHunter = (ctx: CanvasRenderingContext2D, g: GameState) => {
      // Moody midnight kitchen wall
      const wallGrad = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
      wallGrad.addColorStop(0, "#12141d");
      wallGrad.addColorStop(0.55, "#1f202c");
      wallGrad.addColorStop(1, "#2d2624");
      ctx.fillStyle = wallGrad;
      ctx.fillRect(0, 0, LOGICAL_WIDTH, GROUND_Y);

      // Subtle overhead kitchen lamp cone spotlighting the arena
      const lampGrad = ctx.createRadialGradient(
        LOGICAL_WIDTH * 0.5,
        -20,
        30,
        LOGICAL_WIDTH * 0.5,
        GROUND_Y * 0.65,
        360
      );
      lampGrad.addColorStop(0, "rgba(254, 243, 199, 0.14)");
      lampGrad.addColorStop(1, "rgba(254, 243, 199, 0)");
      ctx.fillStyle = lampGrad;
      ctx.fillRect(0, 0, LOGICAL_WIDTH, GROUND_Y);

      const counterFrac = 537 / 720;
      const baseTop = GROUND_Y - 26;
      const Hd = baseTop / counterFrac;
      const bg = getArt("comic-background");
      if (bg) {
        ctx.drawImage(bg, 0, 0, LOGICAL_WIDTH, Hd);
      }

      const fistSlamming = g.attacks.some(
        (a: Attack) => a.kind === "fist" && (a.phase === "drop" || a.phase === "impact")
      );
      const vanishing = fistSlamming && g.status !== "gameover";

      let expr: FaceExpr = g.faceExpression;
      if (g.status === "gameover") {
        expr = "smug";
      } else if (g.status === "idle") {
        expr = Math.floor(g.time / 2.2) % 2 === 1 ? "smug" : "stalk";
      } else if (
        g.attacks.some(
          (a: Attack) =>
            a.phase === "telegraph" ||
            a.phase === "locked" ||
            (a.kind === "fist" && (a.phase === "drop" || a.phase === "impact")) ||
            (a.kind === "lightning" && (a.phase === "drop" || a.phase === "impact"))
        )
      ) {
        expr = "rage";
      }

      const img = getArt("nyx-" + expr) || getArt("nyx-stalk");
      const faceX = LOGICAL_WIDTH * 0.5 + (g.faceLookX - LW * 0.5) * 3 * 0.52;
      const rage = Math.max(g.faceRage, expr === "rage" ? 0.8 : 0);
      const breathY = Math.sin(g.time * 2.2) * 3.5;
      const jitterX = expr === "rage" ? Math.sin(g.time * 62) * rage * 2.2 : 0;
      const jitterY = expr === "rage" ? Math.cos(g.time * 51) * rage * 1.4 : 0;
      const w = 490 + (expr === "rage" ? 12 : 0);
      const h = img ? w * (img.naturalHeight / img.naturalWidth) : w * 760 / 1100;
      const top = baseTop + 8 - h + breathY + jitterY;
      const left = faceX - w * 0.5 + jitterX;

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, LOGICAL_WIDTH, baseTop + 2);
      ctx.clip();

      let visible = true;
      let alpha = 1;
      if (vanishing) {
        const dropping = g.attacks.find((a: Attack) => a.kind === "fist" && a.phase === "drop");
        visible = !!dropping && Math.floor(g.time * 40) % 4 === 0;
        alpha = 0.55;
      }

      if (img && visible) {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.drawImage(img, left, top, w, h);
        ctx.restore();

        if (g.flashTimer > 0) {
          const f = Math.min(1, g.flashTimer / 0.16);
          ctx.save();
          const glow = ctx.createRadialGradient(faceX, top + h * 0.43, 20, faceX, top + h * 0.43, 260);
          glow.addColorStop(0, "rgba(103, 232, 249, " + (0.65 * f).toFixed(3) + ")");
          glow.addColorStop(1, "rgba(103, 232, 249, 0)");
          ctx.fillStyle = glow;
          ctx.fillRect(0, 0, LOGICAL_WIDTH, baseTop);
          ctx.globalAlpha = 0.42 * f;
          ctx.drawImage(tint(img, "#a5f3fc"), left, top, w, h);
          ctx.restore();
        }

        const eyes: Record<FaceExpr, Array<[number, number]>> = {
          stalk: [[477, 325], [629, 323]],
          rage: [[467, 325], [645, 316]],
          smug: [[455, 319], [640, 311]],
        };
        const chosen: FaceExpr = getArt("nyx-" + expr) ? expr : "stalk";
        const shift = Math.max(-4, Math.min(4, (g.roach.x * 3 - faceX) * 0.04));
        const flare = expr === "rage" ? 0.65 : 0.28;
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        for (const e of eyes[chosen]) {
          const ex = left + (e[0] / 1100) * w + shift;
          const ey = top + (e[1] / 760) * h;
          const eg = ctx.createRadialGradient(ex, ey, 1, ex, ey, 25);
          eg.addColorStop(0, "rgba(255,255,255," + (0.45 * flare * alpha).toFixed(3) + ")");
          eg.addColorStop(0.4, expr === "rage"
            ? "rgba(255,120,110," + (0.25 * flare * alpha).toFixed(3) + ")"
            : "rgba(180,230,255," + (0.25 * flare * alpha).toFixed(3) + ")");
          eg.addColorStop(1, "rgba(255,255,255,0)");
          ctx.fillStyle = eg;
          ctx.fillRect(ex - 25, ey - 25, 50, 50);
        }
        ctx.restore();
      } else if (vanishing) {
        // NYX dissolves into dark ink smoke while the fist slams.
        ctx.save();
        const smoke = ctx.createRadialGradient(faceX, top + h * 0.55, 20, faceX, top + h * 0.55, 220);
        smoke.addColorStop(0, "rgba(5,4,12,0.78)");
        smoke.addColorStop(0.65, "rgba(8,6,16,0.45)");
        smoke.addColorStop(1, "rgba(8,6,16,0)");
        ctx.fillStyle = smoke;
        ctx.fillRect(faceX - 230, 0, 460, baseTop);
        ctx.strokeStyle = "rgba(100, 90, 125, 0.55)";
        ctx.lineWidth = 3;
        ctx.lineCap = "round";
        for (let i = 0; i < 5; i++) {
          const sx = faceX - 120 + i * 58;
          const sy = 150 + ((i * 47) % 120) - (g.time * 35) % 25;
          ctx.beginPath();
          ctx.moveTo(sx - 18, sy + 20);
          ctx.bezierCurveTo(sx + 18, sy, sx - 24, sy - 18, sx + 8, sy - 40);
          ctx.stroke();
        }
        ctx.restore();
      }
      ctx.restore();

      // Fixed counter hides the lower edge of every expression.
      if (bg) {
        const sy = bg.naturalHeight * counterFrac;
        ctx.drawImage(bg, 0, sy, bg.naturalWidth, bg.naturalHeight - sy,
          0, baseTop, LOGICAL_WIDTH, Hd - baseTop);
      } else {
        ctx.fillStyle = "#544337";
        ctx.fillRect(0, baseTop, LOGICAL_WIDTH, GROUND_Y - baseTop);
      }

      const edgeGrad = ctx.createRadialGradient(360, 190, 170, 360, 220, 520);
      edgeGrad.addColorStop(0, "rgba(6, 8, 18, 0)");
      edgeGrad.addColorStop(1, "rgba(4, 5, 12, 0.62)");
      ctx.fillStyle = edgeGrad;
      ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

      const fury = Math.min(1, rage + (fistSlamming ? 0.35 : 0));
      if (fury > 0.02) {
        const pulse = 0.85 + 0.15 * Math.sin(g.time * 18);
        const furyGrad = ctx.createRadialGradient(360, 210, 150, 360, 230, 470);
        furyGrad.addColorStop(0, "rgba(160, 10, 20, 0)");
        furyGrad.addColorStop(1, "rgba(150, 8, 18, " + (0.55 * fury * pulse).toFixed(3) + ")");
        ctx.fillStyle = furyGrad;
        ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
      }

        // Richer comic-book perspective floor: moody midnight tiles that still read on a phone
        ctx.save();
        const floorH2 = LOGICAL_HEIGHT - GROUND_Y;
        const floorBase = ctx.createLinearGradient(0, GROUND_Y, 0, LOGICAL_HEIGHT);
        floorBase.addColorStop(0, "#3a2c30");
        floorBase.addColorStop(1, "#221a22");
        ctx.fillStyle = floorBase;
        ctx.fillRect(0, GROUND_Y, LOGICAL_WIDTH, floorH2);
        const tileW2 = 72;
        const midY2 = GROUND_Y + floorH2 * 0.46;
        for (let i = -1; i < Math.ceil(LOGICAL_WIDTH / tileW2) + 2; i++) {
          const x = i * tileW2;
          const isDark = ((i % 2) + 2) % 2 === 0;
          const slantTop = (x + tileW2 * 0.5 - LOGICAL_WIDTH * 0.5) * 0.06;
          const slantBot = (x + tileW2 * 0.5 - LOGICAL_WIDTH * 0.5) * 0.14;
          ctx.fillStyle = isDark ? "#2e2329" : "#46353a";
          ctx.beginPath();
          ctx.moveTo(x, GROUND_Y);
          ctx.lineTo(x + tileW2, GROUND_Y);
          ctx.lineTo(x + tileW2 + slantTop, midY2);
          ctx.lineTo(x + slantTop, midY2);
          ctx.closePath();
          ctx.fill();
          ctx.fillStyle = isDark ? "#3d2e33" : "#2a2026";
          ctx.beginPath();
          ctx.moveTo(x + slantTop, midY2);
          ctx.lineTo(x + tileW2 + slantTop, midY2);
          ctx.lineTo(x + tileW2 + slantBot, LOGICAL_HEIGHT);
          ctx.lineTo(x + slantBot, LOGICAL_HEIGHT);
          ctx.closePath();
          ctx.fill();
        }
        // cool rim light from the kitchen lamp across the floor
        const rim = ctx.createRadialGradient(
          LOGICAL_WIDTH * 0.5,
          GROUND_Y,
          20,
          LOGICAL_WIDTH * 0.5,
          GROUND_Y,
          380
        );
        rim.addColorStop(0, "rgba(170, 190, 230, 0.16)");
        rim.addColorStop(1, "rgba(170, 190, 230, 0)");
        ctx.fillStyle = rim;
        ctx.fillRect(0, GROUND_Y, LOGICAL_WIDTH, floorH2);

        ctx.strokeStyle = "rgba(8, 6, 12, 0.38)";
        ctx.lineWidth = 1.6;
        for (let i = -6; i <= 6; i++) {
          const topX = LOGICAL_WIDTH * 0.5 + i * 64;
          const botX = LOGICAL_WIDTH * 0.5 + i * 92;
          ctx.beginPath();
          ctx.moveTo(topX, GROUND_Y);
          ctx.lineTo(botX, LOGICAL_HEIGHT);
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(0, GROUND_Y + 30);
        ctx.lineTo(LOGICAL_WIDTH, GROUND_Y + 30);
        ctx.stroke();

        ctx.fillStyle = "rgba(0, 0, 0, 0.16)";
        for (let y = GROUND_Y + 8; y < LOGICAL_HEIGHT; y += 9) {
          const off = ((y - GROUND_Y) / 9) % 2 === 0 ? 0 : 4.5;
          for (let x = off; x < LOGICAL_WIDTH; x += 9) {
            ctx.beginPath();
            ctx.arc(x, y, 1.1, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Comic ink line along the top of the baseboard and base of the wall
        ctx.fillStyle = "rgba(5, 4, 8, 0.85)";
        ctx.fillRect(0, baseTop - 2, LOGICAL_WIDTH, 3);
        ctx.restore();

    };

    const drawComicRoach = (ctx: CanvasRenderingContext2D, g: GameState) => {
      const r = g.roach;
      const cx = r.x * 3;
      const bottomY = GROUND_Y;

      // Ground shadow
      if (r.alive || g.deathReason === "squashed" || g.deathReason === "zapped") {
        ctx.fillStyle = "rgba(24, 18, 15, 0.35)";
        ctx.beginPath();
        ctx.ellipse(cx, GROUND_Y + 3, 22, 5.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.save();
      ctx.translate(cx, bottomY);

      // Post-revive invulnerability shield aura
      if (r.alive && r.invulnTimer > 0) {
        const pulse = 0.5 + 0.5 * Math.sin(g.time * 24);
        ctx.strokeStyle = `rgba(56, 189, 248, ${0.55 + pulse * 0.4})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(0, -28, 30, 36, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      ctx.scale(r.dir, 1);

      if (!r.alive && g.deathReason === "squashed") {
        ctx.scale(1.65, 0.24);
      } else {
        ctx.rotate(r.dashTimer > 0 ? 0.18 : 0.08);
        ctx.scale(r.squashX, r.squashY);
      }

      // 1. Cartoon Spinning Wheel-Blur Legs (the roach's ONLY legs, tucked under the belly)
      const wheelX = -2;
      const wheelY = -6;
      if (r.alive) {
        const dash = r.dashTimer > 0;
        const RX = 24 * (dash ? 1.18 : 1);
        const RY = 14;
        // Speed streaks trailing behind the wheel
        ctx.strokeStyle = "rgba(255, 247, 237, 0.6)";
        ctx.lineWidth = 2.2;
        ctx.lineCap = "round";
        const shift = (g.time * 220) % 16;
        ctx.beginPath();
        ctx.moveTo(wheelX - RX * 0.9 - shift * 0.4, wheelY + 4);
        ctx.lineTo(wheelX - RX * 1.7 - shift * 0.4, wheelY + 4);
        ctx.moveTo(wheelX - RX * 0.8 - shift * 0.6, wheelY - 4);
        ctx.lineTo(wheelX - RX * 1.5 - shift * 0.6, wheelY - 4);
        ctx.stroke();

        const blurGrad = ctx.createRadialGradient(wheelX, wheelY, 2, wheelX, wheelY, RX);
        blurGrad.addColorStop(0, "rgba(150, 72, 28, 0.75)");
        blurGrad.addColorStop(0.6, "rgba(110, 48, 16, 0.85)");
        blurGrad.addColorStop(0.88, "rgba(62, 24, 8, 0.9)");
        blurGrad.addColorStop(1, "rgba(40, 15, 5, 0)");
        ctx.fillStyle = blurGrad;
        ctx.beginPath();
        ctx.ellipse(wheelX, wheelY, RX, RY, 0, 0, Math.PI * 2);
        ctx.fill();
        // comic ink rim so the blur reads boldly on the dark floor
        ctx.strokeStyle = "rgba(20, 8, 3, 0.85)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(wheelX, wheelY, RX * 0.92, RY * 0.9, 0, 0, Math.PI * 2);
        ctx.stroke();

        ctx.save();
        ctx.translate(wheelX, wheelY);
        const spin = r.legPhase * 1.35;
        ctx.lineCap = "round";
        ctx.strokeStyle = "rgba(30, 11, 3, 0.95)";
        ctx.lineWidth = 3.6;
        for (let i = 0; i < 4; i++) {
          const a = spin + (i * Math.PI * 2) / 4;
          ctx.beginPath();
          ctx.ellipse(0, 0, RX * 0.62, RY * 0.66, 0, a, a + 1.1);
          ctx.stroke();
        }
        ctx.strokeStyle = "rgba(255, 236, 205, 0.9)";
        ctx.lineWidth = 2.2;
        for (let i = 0; i < 3; i++) {
          const a = -spin * 1.15 + (i * Math.PI * 2) / 3;
          ctx.beginPath();
          ctx.ellipse(0, 0, RX * 0.8, RY * 0.8, 0, a, a + 1.2);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 1b. Illustrated legless masked cockroach sprite (comic art)
      const roachImg = getArt("roach");
      if (!r.alive && g.deathReason === "zapped") {
        const on = Math.floor(g.time * 14) % 2 === 0;
        const w = roachImg ? 92 * (roachImg.naturalWidth / roachImg.naturalHeight) : 88;
        const flashImg = roachImg ? tint(roachImg, on ? "#ffffff" : "#7df9ff") : null;
        ctx.save();
        ctx.shadowColor = "#5ce1ff";
        ctx.shadowBlur = 18;
        if (flashImg) ctx.drawImage(flashImg, -w * 0.5, -98, w, 92);
        ctx.restore();
        ctx.save();
        ctx.strokeStyle = on ? "#16202e" : "#ffffff";
        ctx.fillStyle = ctx.strokeStyle;
        ctx.lineWidth = 3.5;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(-5, -47);
        ctx.lineTo(-10, -12);
        for (let k = 0; k < 4; k++) {
          ctx.moveTo(-22, -42 + k * 8);
          ctx.quadraticCurveTo(-7, -48 + k * 8, 9, -40 + k * 8);
        }
        ctx.stroke();
        ctx.fillStyle = on ? "#ffffff" : "#d8ffff";
        ctx.strokeStyle = "#172333";
        ctx.beginPath();
        ctx.arc(2, -64, 25, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#172333";
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.ellipse(2 + side * 9, -68, 6, 8, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.beginPath();
        ctx.moveTo(-12, -51);
        ctx.lineTo(16, -51);
        for (let k = -8; k <= 12; k += 5) {
          ctx.moveTo(k, -55);
          ctx.lineTo(k, -46);
        }
        ctx.stroke();
        ctx.strokeStyle = "#67e8f9";
        ctx.lineWidth = 3;
        for (const side of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(side * 34, -90);
          ctx.lineTo(side * 44, -76);
          ctx.lineTo(side * 37, -70);
          ctx.lineTo(side * 49, -54);
          ctx.stroke();
        }
        ctx.restore();
        ctx.restore();
        return;
      }
      if (roachImg) {
        const bob = Math.sin(r.legPhase * 0.5) * 1.6;
        const spriteH = 92;
        const spriteW = spriteH * (roachImg.naturalWidth / roachImg.naturalHeight);
        // comic ink drop shadow behind the sprite
        ctx.save();
        ctx.globalAlpha = 0.28;
        ctx.filter = "brightness(0)";
        ctx.drawImage(roachImg, -spriteW * 0.5 + 1, -spriteH - 3 + bob, spriteW, spriteH);
        ctx.restore();
        ctx.drawImage(roachImg, -spriteW * 0.5 - 2, -spriteH - 6 + bob, spriteW, spriteH);
        ctx.restore();
        return;
      }
      ctx.fillStyle = "#8a4a1c";
      ctx.beginPath();
      ctx.ellipse(0, -40, 22, 36, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    const drawRoach = (ctx: CanvasRenderingContext2D, g: GameState) => {
      drawComicRoach(ctx, g);
    };

    const drawBag = (ctx: CanvasRenderingContext2D, c: MoneyBag) => {
      const x = c.x * 3;
      const y = GROUND_Y - 3 + Math.sin(c.bobPhase) * 3;
      ctx.save();
      ctx.fillStyle = "rgba(20, 12, 15, 0.4)";
      ctx.beginPath();
      ctx.ellipse(x, GROUND_Y + 3, 19, 4, 0, 0, Math.PI * 2);
      ctx.fill();

      const glow = ctx.createRadialGradient(x, y - 22, 3, x, y - 22, 34);
      glow.addColorStop(0, "rgba(250, 204, 21, 0.38)");
      glow.addColorStop(1, "rgba(250, 204, 21, 0)");
      ctx.fillStyle = glow;
      ctx.fillRect(x - 35, y - 57, 70, 70);

      const sack = ctx.createLinearGradient(x - 20, y - 35, x + 22, y);
      sack.addColorStop(0, "#f3dc91");
      sack.addColorStop(0.45, "#d8b765");
      sack.addColorStop(1, "#9b7738");
      ctx.fillStyle = sack;
      ctx.strokeStyle = "#211710";
      ctx.lineWidth = 2.6;
      ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(x - 6, y - 34);
      ctx.lineTo(x - 12, y - 46);
      ctx.lineTo(x - 4, y - 43);
      ctx.lineTo(x + 1, y - 47);
      ctx.lineTo(x + 6, y - 43);
      ctx.lineTo(x + 12, y - 45);
      ctx.lineTo(x + 6, y - 34);
      ctx.bezierCurveTo(x + 12, y - 28, x + 23, y - 20, x + 21, y - 7);
      ctx.quadraticCurveTo(x + 20, y + 1, x + 10, y);
      ctx.lineTo(x - 11, y);
      ctx.quadraticCurveTo(x - 22, y, x - 21, y - 8);
      ctx.bezierCurveTo(x - 22, y - 20, x - 11, y - 28, x - 6, y - 34);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = "rgba(100, 65, 28, 0.55)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x + 13, y - 20);
      ctx.quadraticCurveTo(x + 18, y - 10, x + 13, y - 4);
      ctx.moveTo(x - 15, y - 5);
      ctx.lineTo(x - 10, y - 7);
      ctx.stroke();

      ctx.strokeStyle = "#f9edbf";
      ctx.lineWidth = 2.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(x - 13, y - 11);
      ctx.quadraticCurveTo(x - 15, y - 20, x - 9, y - 27);
      ctx.stroke();

      ctx.fillStyle = "#dc4438";
      ctx.strokeStyle = "#211710";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(x - 8, y - 36);
      ctx.lineTo(x + 8, y - 36);
      ctx.lineTo(x + 7, y - 31);
      ctx.lineTo(x + 15, y - 27);
      ctx.lineTo(x + 10, y - 24);
      ctx.lineTo(x + 2, y - 31);
      ctx.lineTo(x - 7, y - 31);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.font = "900 25px " + COMIC_FONT;
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = "#3d2914";
      ctx.fillText("$", x, y - 6);

      const tw = (Math.sin(c.bobPhase * 1.7) + 1) * 0.5;
      if (tw > 0.35) {
        sparkle(ctx, x + 17, y - 35, 3 + tw * 5, "#fffbe6");
      }
      ctx.restore();
    };

    const comicLabel = (ctx: CanvasRenderingContext2D, text: string, x: number, y: number, color: string, size = 13) => {
      ctx.save();
      ctx.font = "900 " + size + "px " + COMIC_FONT;
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      ctx.lineJoin = "round";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#17111c";
      ctx.strokeText(text, x, y);
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
      ctx.restore();
    };

    const drawComicBolt = (ctx: CanvasRenderingContext2D, x: number, seed: number, frame: number, alpha: number) => {
      const pts: Array<[number, number]> = [[x, 0]];
      const segments = 10;
      for (let i = 1; i < segments; i++) {
        const offset = (hashRand(seed + frame * 13 + i) - 0.5) * 48;
        pts.push([x + offset, (GROUND_Y * i) / segments]);
      }
      pts.push([x, GROUND_Y]);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.lineJoin = "miter";
      ctx.lineCap = "round";
      const path = () => {
        ctx.beginPath();
        pts.forEach((p: [number, number], i: number) => {
          if (i === 0) ctx.moveTo(p[0], p[1]);
          else ctx.lineTo(p[0], p[1]);
        });
      };
      const styles: Array<[number, string]> = [
        [25, "rgba(34, 211, 238, 0.28)"],
        [15, "#111827"],
        [10, "#38bdf8"],
        [5, "#ffffff"],
      ];
      for (const s of styles) {
        path();
        ctx.lineWidth = s[0];
        ctx.strokeStyle = s[1];
        if (s[0] === 10) {
          ctx.shadowColor = "#67e8f9";
          ctx.shadowBlur = 18;
        }
        ctx.stroke();
        ctx.shadowBlur = 0;
      }
      for (const i of [2, 5, 8]) {
        const p = pts[i];
        const dir = hashRand(seed + i + frame) > 0.5 ? 1 : -1;
        ctx.beginPath();
        ctx.moveTo(p[0], p[1]);
        ctx.lineTo(p[0] + dir * 24, p[1] + 16);
        ctx.lineTo(p[0] + dir * 20, p[1] + 27);
        ctx.lineTo(p[0] + dir * 43, p[1] + 43);
        ctx.strokeStyle = "#111827";
        ctx.lineWidth = 7;
        ctx.stroke();
        ctx.strokeStyle = "#a5f3fc";
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      ctx.restore();
    };

    const drawAttacks = (ctx: CanvasRenderingContext2D, g: GameState) => {
      g.attacks.forEach((a: Attack) => {
        const x = a.x * 3;
        const w = a.width * 3;
        const warn = a.phase === "telegraph" || a.phase === "locked" || a.phase === "drop";
        const locked = a.phase !== "telegraph";
        const pulse = 0.5 + 0.5 * Math.sin(g.time * (locked ? 44 : 18));

        if (a.kind === "fist") {
          if (a.impactRing > 0) {
            const expand = (1 - a.impactRing) * 60;
            ctx.strokeStyle = "rgba(255, 247, 237, " + (a.impactRing * 0.7).toFixed(3) + ")";
            ctx.lineWidth = 3 * a.impactRing;
            ctx.beginPath();
            ctx.ellipse(x, GROUND_Y + 2, w * 0.45 + expand, 7 + expand * 0.14, 0, 0, Math.PI * 2);
            ctx.stroke();
          }
          if (warn) {
            const shadowScale = a.phase === "telegraph"
              ? 0.65 + (1 - a.phaseTimer / a.telegraphDuration) * 0.35
              : 1.05;
            ctx.fillStyle = locked
              ? "rgba(239, 68, 68, " + (0.42 + pulse * 0.25).toFixed(3) + ")"
              : "rgba(245, 158, 11, " + (0.28 + pulse * 0.16).toFixed(3) + ")";
            ctx.beginPath();
            ctx.ellipse(x, GROUND_Y + 3, w * 0.52 * shadowScale, 9, 0, 0, Math.PI * 2);
            ctx.fill();
            if (locked) {
              ctx.strokeStyle = "#fca5a5";
              ctx.lineWidth = 2.2;
              ctx.stroke();
            }
            if (a.phase !== "drop") {
              const color = locked ? "#f87171" : "#fbbf24";
              comicLabel(ctx, "SMASH!", x, 32 + pulse * 5, color);
              ctx.strokeStyle = color;
              ctx.lineWidth = 3;
              ctx.lineCap = "round";
              ctx.beginPath();
              ctx.moveTo(x - 10, 42 + pulse * 5);
              ctx.lineTo(x, 52 + pulse * 5);
              ctx.lineTo(x + 10, 42 + pulse * 5);
              ctx.stroke();
            }
          }
        if (a.phase === "drop" || a.phase === "impact" || a.phase === "retreat") {
        // Draw the actual hand when striking / holding / retreating

          const handImg = getArt("fist");
          if (handImg) {
            ctx.save();
            const aspect = handImg.naturalWidth / handImg.naturalHeight;
            let drawW = a.width * 3 * 1.12;
            let drawH = drawW / aspect;
            const fistH = drawH;
            const squeeze = 0;
            const impactSquash =
              a.phase === "impact" ? Math.max(0, 1 - a.phaseTimer / 0.12) : 1;
            const sx = 1 - squeeze * 0.12 + (a.phase === "impact" ? (1 - impactSquash) * 0.08 : 0);
            const sy = 1 + squeeze * 0.04 - (a.phase === "impact" ? (1 - impactSquash) * 0.06 : 0);

            // comic motion streaks while striking
            if (a.phase === "drop") {
              ctx.strokeStyle = "rgba(255, 247, 237, 0.55)";
              ctx.lineWidth = 3;
              ctx.lineCap = "round";
              for (const s of [-1, 1]) {
                const lx = a.x * 3 + s * (drawW * 0.5 + 12);
                ctx.beginPath();
                ctx.moveTo(lx, Math.max(0, a.y * 3 - drawH * 0.9));
                ctx.lineTo(lx, Math.max(0, a.y * 3 - drawH * 0.45));
                ctx.stroke();
              }
            }

            ctx.translate(a.x * 3, a.y * 3 + 2);
            ctx.scale(sx, sy);
            // Continue the comic sleeve to the ceiling without enlarging the fist.
            if (a.y * 3 + 2 - fistH * sy > -10) {
              const topExt = (-(a.y * 3 + 2) - 50) / sy;
              const u = drawW / 242;
              const left = -drawW * 0.5 + 3 * u;
              const right = -drawW * 0.5 + 159 * u;
              const sleeve = ctx.createLinearGradient(left, 0, right, 0);
              sleeve.addColorStop(0, "#2f4e56");
              sleeve.addColorStop(0.18, "#50757d");
              sleeve.addColorStop(0.7, "#50777e");
              sleeve.addColorStop(1, "#304c54");
              ctx.fillStyle = sleeve;
              ctx.fillRect(left, topExt, right - left, -fistH - topExt + 3);
              ctx.strokeStyle = "#080a0e";
              ctx.lineWidth = 5 * u;
              ctx.beginPath();
              ctx.moveTo(left, topExt);
              ctx.lineTo(left, -fistH + 3);
              ctx.moveTo(right, topExt);
              ctx.lineTo(right, -fistH + 3);
              ctx.stroke();
            }
            // ink shadow offset
            ctx.save();
            ctx.globalAlpha = 0.35;
            ctx.filter = "brightness(0)";
            ctx.drawImage(handImg, -drawW * 0.5 + 5, -drawH + 4, drawW, drawH);
            ctx.restore();
            ctx.drawImage(handImg, -drawW * 0.5, -drawH, drawW, drawH);
            ctx.restore();

            // comic hit flash + dust puffs on impact
            if (a.impactRing > 0.55) {
              const f = (a.impactRing - 0.55) / 0.45;
              ctx.save();
              ctx.globalAlpha = f * 0.85;
              ctx.fillStyle = "#fff7ed";
              ctx.beginPath();
              const rr = a.width * 3 * 0.55;
              for (let k = 0; k < 16; k++) {
                const ang = (k / 16) * Math.PI * 2;
                const rad = k % 2 === 0 ? rr : rr * 0.62;
                const px = a.x * 3 + Math.cos(ang) * rad;
                const py = GROUND_Y - 6 + Math.sin(ang) * rad * 0.32;
                if (k === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
              }
              ctx.closePath();
              ctx.fill();
              ctx.restore();
            }
            if (a.impactRing > 0) {
              const p = 1 - a.impactRing;
              ctx.save();
              ctx.fillStyle = `rgba(226, 212, 190, ${(a.impactRing * 0.7).toFixed(3)})`;
              ctx.strokeStyle = "rgba(20, 16, 14, 0.7)";
              ctx.lineWidth = 1.6;
              for (const s of [-1, 1]) {
                const px = a.x * 3 + s * (a.width * 3 * 0.5 + 6 + p * 34);
                const py = GROUND_Y - 2 - p * 14;
                const pr = 6 + p * 12;
                ctx.beginPath();
                ctx.arc(px, py, pr, 0, Math.PI * 2);
                ctx.arc(px - s * pr * 0.7, py + 2, pr * 0.7, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
              }
              ctx.restore();
            }
          } else {
            const fx = a.x * 3;
            const fy = a.y * 3 + 2;
            ctx.fillStyle = "#3f6369";
            ctx.fillRect(fx - 28, 0, 56, Math.max(0, fy - 65));
            ctx.fillStyle = "#eee0bf";
            ctx.strokeStyle = "#17131a";
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.roundRect(fx - 46, fy - 78, 92, 78, 18);
            ctx.fill();
            ctx.stroke();
          }
        }

        } else {
          if (warn) {
            ctx.save();
            const beam = ctx.createLinearGradient(x - w * 0.5, 0, x + w * 0.5, 0);
            const rgb = locked ? "103, 232, 249" : "253, 224, 71";
            beam.addColorStop(0, "rgba(" + rgb + ",0.03)");
            beam.addColorStop(0.2, "rgba(" + rgb + "," + (0.16 + pulse * 0.15).toFixed(3) + ")");
            beam.addColorStop(0.5, "rgba(" + rgb + "," + (0.28 + pulse * 0.25).toFixed(3) + ")");
            beam.addColorStop(0.8, "rgba(" + rgb + "," + (0.16 + pulse * 0.15).toFixed(3) + ")");
            beam.addColorStop(1, "rgba(" + rgb + ",0.03)");
            ctx.fillStyle = beam;
            ctx.fillRect(x - w * 0.5, 40, w, GROUND_Y - 40);

            ctx.strokeStyle = locked ? "rgba(165,243,252,0.85)" : "rgba(253,224,71,0.75)";
            ctx.lineWidth = locked ? 2.5 : 1.8;
            ctx.setLineDash([12, 9]);
            ctx.lineDashOffset = -g.time * 70;
            ctx.beginPath();
            ctx.moveTo(x - w * 0.42, 45);
            ctx.lineTo(x - w * 0.42, GROUND_Y);
            ctx.moveTo(x + w * 0.42, 45);
            ctx.lineTo(x + w * 0.42, GROUND_Y);
            ctx.stroke();
            ctx.setLineDash([]);

            // Ink-outlined storm cloud
            ctx.fillStyle = "#34334f";
            ctx.strokeStyle = "#111019";
            ctx.lineWidth = 4;
            ctx.beginPath();
            ctx.moveTo(x - 30, 48);
            ctx.bezierCurveTo(x - 48, 43, x - 39, 22, x - 23, 24);
            ctx.bezierCurveTo(x - 19, 5, x + 8, 3, x + 14, 19);
            ctx.bezierCurveTo(x + 36, 12, x + 48, 36, x + 34, 48);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.strokeStyle = "#66658c";
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.moveTo(x - 18, 24);
            ctx.quadraticCurveTo(x - 9, 13, x + 3, 17);
            ctx.stroke();

            for (let i = 0; i < 2; i++) {
              const t = Math.floor(g.time * 18) + i * 5;
              const sx = x + (hashRand(a.seed + t) - 0.5) * 50;
              const sy = 42 + i * 3;
              ctx.beginPath();
              ctx.moveTo(sx, sy);
              ctx.lineTo(sx - 5, sy + 9);
              ctx.lineTo(sx + 3, sy + 9);
              ctx.lineTo(sx - 3, sy + 19);
              ctx.strokeStyle = i === 0 ? "#fde047" : "#a5f3fc";
              ctx.lineWidth = 2.5;
              ctx.stroke();
            }

            ctx.fillStyle = locked ? "rgba(34,211,238,0.55)" : "rgba(250,204,21,0.42)";
            ctx.strokeStyle = locked ? "#cffafe" : "#fef08a";
            ctx.lineWidth = 2.2;
            ctx.beginPath();
            ctx.ellipse(x, GROUND_Y + 3, w * (0.48 + pulse * 0.06), 8 + pulse * 2, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            for (let i = 0; i < 3; i++) {
              const t = Math.floor(g.time * 22) + i * 7;
              const sx = x + (hashRand(a.seed + t) - 0.5) * w * 0.85;
              sparkle(ctx, sx, GROUND_Y - 3 - (t % 3) * 3, 5 + (i % 2) * 3, i === 1 ? "#ffffff" : "#fef08a");
            }
            comicLabel(ctx, "ZAP!", x, 78 + pulse * 4, locked ? "#cffafe" : "#fde047", 16);
            ctx.restore();
          }

          if (a.phase === "impact" || a.phase === "retreat") {
            ctx.save();
            const alpha = a.phase === "impact" ? 1 : Math.max(0, a.phaseTimer / 0.28);
            ctx.globalAlpha = alpha;
            ctx.fillStyle = "#100d13";
            ctx.beginPath();
            for (let k = 0; k < 16; k++) {
              const ang = (k / 16) * Math.PI * 2;
              const rad = k % 2 === 0 ? 1 : 0.72;
              const px = x + Math.cos(ang) * w * 0.62 * rad;
              const py = GROUND_Y + 3 + Math.sin(ang) * 10 * rad;
              if (k === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.fill();
            if (a.phase === "impact") {
              ctx.strokeStyle = "#67e8f9";
              ctx.lineWidth = 2;
              ctx.stroke();
            }
            ctx.strokeStyle = "rgba(180,180,200,0.65)";
            ctx.lineWidth = 3;
            ctx.lineCap = "round";
            for (const side of [-1, 1]) {
              ctx.beginPath();
              ctx.moveTo(x + side * 12, GROUND_Y);
              ctx.quadraticCurveTo(x + side * 20, GROUND_Y - 12, x + side * 10, GROUND_Y - 24);
              ctx.stroke();
            }
            ctx.restore();
          }
          if (a.phase === "impact") {
            const alpha = a.phaseTimer > 0.06 ? 1 : 0.65;
            drawComicBolt(ctx, x, a.seed, Math.floor(g.time * 24), alpha);
            ctx.save();
            ctx.fillStyle = "#cffafe";
            ctx.strokeStyle = "#111827";
            ctx.lineWidth = 3;
            ctx.beginPath();
            for (let k = 0; k < 16; k++) {
              const ang = (k / 16) * Math.PI * 2;
              const rad = (k % 2 === 0 ? 1 : 0.42) * (0.55 + pulse * 0.2);
              const px = x + Math.cos(ang) * w * rad;
              const py = GROUND_Y - 2 + Math.sin(ang) * 22 * rad;
              if (k === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          }
        }
      });
    };

    const drawOverlay = (ctx: CanvasRenderingContext2D, g: GameState) => {
      if (g.status === "idle") {
        ctx.fillStyle = "rgba(15, 14, 18, 0.56)";
        ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

        ctx.fillStyle = "#fafaf9";
        ctx.font = "800 40px system-ui, -apple-system, sans-serif";
        ctx.textAlign = "center";
        ctx.save();
        ctx.font = "800 15px " + COMIC_FONT;
        ctx.letterSpacing = "3px";
        ctx.fillStyle = "#fde68a";
        ctx.lineWidth = 5;
        ctx.lineJoin = "round";
        ctx.strokeStyle = "rgba(15, 12, 20, 0.9)";
        ctx.strokeText("PLAYER VS ENVIRONMENT PRESENTS", LOGICAL_WIDTH * 0.5, 112);
        ctx.fillText("PLAYER VS ENVIRONMENT PRESENTS", LOGICAL_WIDTH * 0.5, 112);
        ctx.restore();

        ctx.textAlign = "center";
        ctx.font = "900 54px " + COMIC_FONT;
        ctx.lineJoin = "round";
        ctx.lineWidth = 9;
        ctx.strokeStyle = "#17111c";
        ctx.strokeText("NYX'S REVENGE", LOGICAL_WIDTH * 0.5 + 3, 171);
        ctx.strokeText("NYX'S REVENGE", LOGICAL_WIDTH * 0.5, 167);
        ctx.fillStyle = "#fbbf24";
        ctx.fillText("NYX'S REVENGE", LOGICAL_WIDTH * 0.5, 167);

        ctx.fillStyle = "#e7e5e4";
        ctx.font = "500 16px system-ui, -apple-system, sans-serif";
        ctx.fillText(
          "One button: tap to flip & dash, collect money bags, and dodge NYX's fists & lightning.",
          LOGICAL_WIDTH * 0.5,
          198
        );

        ctx.fillStyle = "#f59e0b";
        ctx.beginPath();
        ctx.roundRect(LOGICAL_WIDTH * 0.5 - 120, 228, 240, 46, 23);
        ctx.fill();

        ctx.fillStyle = "#1c1917";
        ctx.font = "700 15px system-ui, -apple-system, sans-serif";
        ctx.fillText("TAP OR PRESS SPACE TO START", LOGICAL_WIDTH * 0.5, 256);
      } else if (g.status === "gameover") {
        ctx.fillStyle = "rgba(15, 14, 18, 0.62)";
        ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

        ctx.fillStyle = "#f87171";
        ctx.font = "800 42px system-ui, -apple-system, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(
          g.deathReason === "zapped" ? "ZAPPED!" : "SQUASHED!",
          LOGICAL_WIDTH * 0.5,
          164
        );

        ctx.fillStyle = "#fafaf9";
        ctx.font = "600 19px system-ui, -apple-system, sans-serif";
        ctx.fillText(
          `Score: ${g.score}   •   Dodges: ${g.dodges}   •   Best: ${g.bestScore}`,
          LOGICAL_WIDTH * 0.5,
          204
        );

        ctx.fillStyle = "#fafaf9";
        ctx.beginPath();
        ctx.roundRect(LOGICAL_WIDTH * 0.5 - 165, 232, 330, 44, 22);
        ctx.fill();

        ctx.fillStyle = "#1c1917";
        ctx.font = "700 14px system-ui, -apple-system, sans-serif";
        ctx.fillText(
          g.reviveUsed
            ? "TAP OR SPACE TO RETRY"
            : "USE BUTTONS BELOW TO REVIVE OR RETRY",
          LOGICAL_WIDTH * 0.5,
          259
        );
      }
    };

    const getIntroPanel = (index: number): HTMLImageElement | null => {
      if (index < 0 || index >= INTRO_CAPTIONS.length) return null;
      return getArt("intro-panel-" + (index + 1));
    };

    const updateIntro = (dt: number) => {
      const intro = introRef.current;
      if (intro.index < 0) return;
      const index = intro.index;
      if (!intro.entered) {
        intro.waited += dt;
        if (index < INTRO_CAPTIONS.length && !getIntroPanel(index) && intro.waited < 3) return;
        intro.entered = true;
        const audio = audioRef.current;
        audio.whenReady(() => {
          if (introRef.current.index !== index) return;
          if (index === 5 || index === 6) audio.playZap();
          else if (index === 4) audio.playCharge(1.1);
          else if (index === 3) audio.playFlip();
          else if (index === INTRO_CAPTIONS.length) audio.playBag();
        });
        return;
      }
      intro.time += dt;
      const duration = index < INTRO_CAPTIONS.length ? INTRO_PANEL_SECONDS : INTRO_END_SECONDS;
      if (intro.time >= duration) advanceIntro();
    };

    const drawIntroScene = (ctx: CanvasRenderingContext2D, index: number, time: number, offsetX: number) => {
      const progress = Math.min(1, time / (index < INTRO_CAPTIONS.length ? INTRO_PANEL_SECONDS : INTRO_END_SECONDS));
      ctx.save();
      ctx.translate(offsetX, 0);
      if (index < INTRO_CAPTIONS.length) {
        const panel = getIntroPanel(index);
        if (panel) {
          const iw = panel.naturalWidth;
          const ih = panel.naturalHeight;
          // Scale the entire panel, preserving every part of the artwork.
          const maxW = LOGICAL_WIDTH - 40;
          const maxH = LOGICAL_HEIGHT - 36;
          const fit = Math.min(maxW / iw, maxH / ih);
          const zoom = 0.955 + 0.045 * progress;
          const w = iw * fit * zoom;
          const h = ih * fit * zoom;
          const dir = index % 2 === 0 ? 1 : -1;
          const cx = LOGICAL_WIDTH / 2 + dir * (progress - 0.5) * 12;
          const cy = LOGICAL_HEIGHT / 2 - 2 + (0.5 - progress) * 4;
          const lightning = index === 5 || index === 6;
          ctx.save();
          if (lightning && time < 0.22) {
            ctx.translate(Math.sin(time * 110) * 3, Math.cos(time * 95) * 2);
          }
          ctx.shadowColor = lightning ? "#67e8f9" : "#d6b85a";
          ctx.shadowBlur = 0;
          ctx.shadowOffsetX = 5;
          ctx.shadowOffsetY = 5;
          ctx.drawImage(panel, cx - w / 2, cy - h / 2, w, h);
          ctx.restore();
        }

      } else {
        const cx = LOGICAL_WIDTH / 2;
        ctx.save();
        ctx.fillStyle = "rgba(250, 204, 21, 0.12)";
        for (let k = 0; k < 18; k++) {
          const a = (k / 18) * Math.PI * 2 + time * 0.04;
          ctx.beginPath();
          ctx.moveTo(cx, 225);
          ctx.lineTo(cx + Math.cos(a) * 800, 225 + Math.sin(a) * 800);
          ctx.lineTo(cx + Math.cos(a + 0.13) * 800, 225 + Math.sin(a + 0.13) * 800);
          ctx.closePath();
          ctx.fill();
        }
        comicLabel(ctx, "Now the roach must survive", cx, 143, "#fafaf9", 38);
        ctx.font = "900 62px " + COMIC_FONT;
        ctx.textAlign = "center";
        ctx.lineJoin = "round";
        ctx.lineWidth = 10;
        ctx.strokeStyle = "#17111c";
        ctx.strokeText("NYX'S REVENGE.", cx + 3, 218);
        ctx.strokeText("NYX'S REVENGE.", cx, 215);
        ctx.fillStyle = "#fbbf24";
        ctx.fillText("NYX'S REVENGE.", cx, 215);
        const roach = getArt("roach");
        if (roach) {
          const rh = 172 + progress * 10;
          const rw = rh * roach.naturalWidth / roach.naturalHeight;
          ctx.drawImage(roach, cx - rw / 2, 252 - progress * 4, rw, rh);
        }
        ctx.restore();
      }
      ctx.restore();
    };

    const drawIntro = (ctx: CanvasRenderingContext2D) => {
      const intro = introRef.current;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
      ctx.clip();
      ctx.fillStyle = "#17111f";
      ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
      ctx.fillStyle = "rgba(255, 255, 255, 0.055)";
      for (let y = 8; y < LOGICAL_HEIGHT; y += 16) {
        for (let x = 8 + ((y / 16) % 2) * 8; x < LOGICAL_WIDTH; x += 16) {
          ctx.fillRect(x, y, 2.5, 2.5);
        }
      }

      const transition = 0.24;
      if (intro.previous >= 0 && intro.time < transition) {
        const t = Math.max(0, Math.min(1, intro.time / transition));
        const ease = 1 - Math.pow(1 - t, 3);
        drawIntroScene(ctx, intro.previous, intro.previousTime, -120 * ease);
        const edge = -120 + (LOGICAL_WIDTH + 240) * (1 - ease);
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(edge + 70, 0);
        ctx.lineTo(LOGICAL_WIDTH + 200, 0);
        ctx.lineTo(LOGICAL_WIDTH + 200, LOGICAL_HEIGHT);
        ctx.lineTo(edge - 70, LOGICAL_HEIGHT);
        ctx.closePath();
        ctx.clip();
        ctx.fillStyle = "#17111f";
        ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
        drawIntroScene(ctx, intro.index, intro.time, 160 * (1 - ease));
        ctx.restore();
        ctx.beginPath();
        ctx.moveTo(edge + 70, 0);
        ctx.lineTo(edge - 70, LOGICAL_HEIGHT);
        ctx.lineWidth = 16;
        ctx.strokeStyle = "#fbbf24";
        ctx.stroke();
        ctx.lineWidth = 4;
        ctx.strokeStyle = "#100c14";
        ctx.stroke();
      } else {
        drawIntroScene(ctx, intro.index, intro.time, 0);
      }

      if ((intro.index === 5 || intro.index === 6) && intro.entered && intro.time < 0.28) {
        ctx.fillStyle = "#f0fdff";
        ctx.globalAlpha = 0.62 * (1 - intro.time / 0.28);
        ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
        ctx.globalAlpha = 1;
      }
      ctx.restore();
    };

    const render = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.floor(LOGICAL_WIDTH * dpr);
      const targetH = Math.floor(LOGICAL_HEIGHT * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const g = stateRef.current;
      ctx.save();
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.scale(dpr, dpr);
      ctx.fillStyle = "#12141d";
      ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

      if (introRef.current.index >= 0) {
        drawIntro(ctx);
        ctx.restore();
        return;
      }

      if (g.shakeTimer > 0) {
        const mag = g.shakeIntensity * 3 * (g.shakeTimer / 0.25);
        ctx.translate((Math.random() - 0.5) * mag * 2, (Math.random() - 0.5) * mag * 2);
      }

      drawStageAndHunter(ctx, g);
      drawBag(ctx, g.bag);
      drawRoach(ctx, g);
      drawAttacks(ctx, g);

      g.particles.forEach((p: Particle) => {
        const alpha = Math.max(0, 1 - p.life / p.maxLife);
        const px = p.x * 3;
        const py = p.y * 3 + 2;
        const size = p.size * 1.5 * (0.4 + alpha * 0.6);
        ctx.globalAlpha = alpha;
        if (p.color === "#fff4a0") {
          ctx.fillStyle = "#facc15";
          ctx.strokeStyle = "#713f12";
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.ellipse(px, py, size * 0.65 + 1.5, size + 2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else if (p.color === "#ffffff") {
          sparkle(ctx, px, py, size + 3, p.color);
        } else {
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(px, py, size, 0, Math.PI * 2);
          ctx.fill();
        }
      });
      ctx.globalAlpha = 1;

      g.floats.forEach((f: FloatingText) => {
        ctx.globalAlpha = Math.max(0, 1 - f.life / f.maxLife);
        ctx.font = "800 15px " + COMIC_FONT;
        const half = ctx.measureText(f.text).width * 0.5 + 5;
        const fx = Math.max(half, Math.min(LOGICAL_WIDTH - half, f.x * 3));
        comicLabel(ctx, f.text, fx, f.y * 3 + 2, f.color, 15);
      });
      ctx.globalAlpha = 1;

      if (g.flashTimer > 0) {
        const f = Math.min(1, g.flashTimer / 0.16);
        ctx.save();
        ctx.globalAlpha = 0.12 + f * 0.22;
        ctx.fillStyle = g.flashTimer > 0.09 ? "#f0fdff" : "#67e8f9";
        ctx.fillRect(-20, -20, LOGICAL_WIDTH + 40, LOGICAL_HEIGHT + 40);
        ctx.restore();

      }

      drawOverlay(ctx, g);
      ctx.restore();
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
      updateIntro(Math.min(0.25, Math.max(0, (now - lastTs) / 1000)));
      lastTs = now;
      update(dt);
      render();
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [spawnBurst]);

  const handleControlPointerDown = (
    e: PointerEvent<HTMLCanvasElement | HTMLButtonElement>
  ) => {
    e.preventDefault();
    handleActionPress();
  };

  return (
    <div
      style={{
        width: "100%",
        backgroundColor: theme.bg.base,
        color: theme.text.primary,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        padding: "16px 12px 20px",
        boxSizing: "border-box",
        userSelect: "none",
        WebkitUserSelect: "none",
        WebkitTouchCallout: "none",
      }}
    >
      <div className="game-shell" style={{ width: "100%" }}>
        {/* Header & HUD */}
        <div className="game-header"
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "12px",
            marginBottom: "12px",
          }}
        >
          <div>
            <div
              style={{
                marginBottom: "3px",
                fontSize: "10px",
                fontWeight: 800,
                letterSpacing: "0.12em",
                color: theme.text.secondary,
              }}
            >
              PLAYER VS ENVIRONMENT PRESENTS
            </div>
            <h1
              style={{
                margin: 0,
                fontSize: "25px",
                fontWeight: 900,
                letterSpacing: "-0.02em",
                color: theme.text.primary,
              }}
            >
              NYX'S REVENGE
            </h1>
            <p
              style={{
                margin: "2px 0 0",
                fontSize: "13px",
                color: theme.text.secondary,
              }}
            >
              Dodge NYX&apos;s fists &amp; lightning and collect money bags with one button.
            </p>
          </div>

          <div className="game-hud" style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <div style={{ textAlign: "right" }}>
              <div
                style={{
                  fontSize: "11px",
                  textTransform: "uppercase",
                  letterSpacing: "0.06em",
                  color: theme.text.tertiary,
                }}
              >
                Score
              </div>
              <div
                style={{
                  fontSize: "20px",
                  fontWeight: 600,
                  fontVariantNumeric: "tabular-nums",
                  color: theme.text.primary,
                }}
              >
                {hudScore}
              </div>
            </div>

            <div style={{ textAlign: "right" }}>
              <div
                style={{
                  fontSize: "11px",
                  textTransform: "uppercase",
                  letterSpacing: "0.06em",
                  color: theme.text.tertiary,
                }}
              >
                Dodges
              </div>
              <div
                style={{
                  fontSize: "20px",
                  fontWeight: 600,
                  fontVariantNumeric: "tabular-nums",
                  color: theme.text.secondary,
                }}
              >
                {hudDodges}
              </div>
            </div>

            <div style={{ textAlign: "right" }}>
              <div
                style={{
                  fontSize: "11px",
                  textTransform: "uppercase",
                  letterSpacing: "0.06em",
                  color: theme.text.tertiary,
                }}
              >
                Best
              </div>
              <div
                style={{
                  fontSize: "20px",
                  fontWeight: 600,
                  fontVariantNumeric: "tabular-nums",
                  color: theme.text.secondary,
                }}
              >
                {hudBest}
              </div>
            </div>

            <button
              type="button"
              onClick={toggleMute}
              style={{
                padding: "7px 11px",
                borderRadius: "8px",
                border: `1px solid ${theme.border.default}`,
                backgroundColor: theme.fill.secondary,
                color: theme.text.primary,
                fontSize: "13px",
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              {muted ? "Off" : "Sound"}
            </button>
          </div>
        </div>

        {/* Fixed-Arena Game Canvas + 5s Dummy Ad Overlay */}
        <div className="game-arena"
          style={{
            position: "relative",
            width: "100%",
            borderRadius: "14px",
            overflow: "hidden",
            border: `1px solid ${theme.border.default}`,
            backgroundColor: "#12141d",
            touchAction: "none",
          }}
        >
          <canvas
            ref={canvasRef}
            onPointerDown={handleControlPointerDown}
            style={{
              display: "block",
              width: "100%",
              height: "auto",
              aspectRatio: `${LOGICAL_WIDTH} / ${LOGICAL_HEIGHT}`,
              cursor: "pointer",
              touchAction: "none",
              WebkitTapHighlightColor: "transparent",
            }}
          />

          {/* Hidden decoded copies of the uploaded comic art, drawn into the canvas */}
          <div
            ref={artHostRef}
            aria-hidden="true"
            style={{
              position: "absolute",
              width: 1,
              height: 1,
              overflow: "hidden",
              opacity: 0,
              pointerEvents: "none",
            }}
          >
            <img src="./assets/comic-kitchen-bg.webp" alt="comic-background" />
            <img src="./assets/comic-nyx-stalk.webp" alt="nyx-stalk" />
            <img src="./assets/comic-nyx-rage.webp" alt="nyx-rage" />
            <img src="./assets/comic-nyx-smug.webp" alt="nyx-smug" />
            <img src="./assets/hand-fist.webp" alt="fist" />
            <img src="./assets/roach-masked.webp" alt="roach" />
            <img src="./assets/intro-panel-1.webp" alt="intro-panel-1" />
            <img src="./assets/intro-panel-2.webp" alt="intro-panel-2" />
            <img src="./assets/intro-panel-3.webp" alt="intro-panel-3" />
            <img src="./assets/intro-panel-4.webp" alt="intro-panel-4" />
            <img src="./assets/intro-panel-5.webp" alt="intro-panel-5" />
            <img src="./assets/intro-panel-6.webp" alt="intro-panel-6" />
            <img src="./assets/intro-panel-7.webp" alt="intro-panel-7" />
            <img src="./assets/intro-panel-8.webp" alt="intro-panel-8" />
          </div>

          {introStep < 0 && status === "idle" && (
            <button
              type="button"
              onPointerDown={(e: PointerEvent<HTMLButtonElement>) => e.stopPropagation()}
              onClick={(e: MouseEvent<HTMLButtonElement>) => {
                e.stopPropagation();
                replayIntro();
              }}
              style={{
                position: "absolute", left: "50%", top: "64%",
                transform: "translateX(-50%)", zIndex: 5, whiteSpace: "nowrap", ...{
                padding: "9px 16px",
                minHeight: "38px",
                borderRadius: "4px",
                border: "2px solid #17111c",
                backgroundColor: "#fbbf24",
                color: "#17111c",
                boxShadow: "3px 3px 0 #17111c",
                fontFamily: COMIC_FONT,
                fontSize: "14px",
                fontWeight: 900,
                letterSpacing: "0.03em",
                cursor: "pointer",
                touchAction: "manipulation",
              },
              }}
            >
              Watch Intro
            </button>
          )}



          {activeAd && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                backgroundColor: "rgba(10, 11, 18, 0.94)",
                color: "#fafaf9",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                padding: "20px",
                textAlign: "center",
                zIndex: 10,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  fontSize: "11px",
                  fontWeight: 700,
                  letterSpacing: "0.08em",
                  textTransform: "uppercase",
                  color: "#fbbf24",
                  marginBottom: "8px",
                }}
              >
                <span>DUMMY AD</span>
                <span>•</span>
                <span>{activeAd.tierLabel}</span>
                <span>•</span>
                <span>eCPM {activeAd.simulatedEcpm}</span>
              </div>

              <div
                style={{
                  fontSize: "24px",
                  fontWeight: 800,
                  letterSpacing: "-0.02em",
                  marginBottom: "6px",
                }}
              >
                {activeAd.headline}
              </div>

              <div
                style={{
                  fontSize: "14px",
                  color: "#d6d3d1",
                  maxWidth: "380px",
                  marginBottom: "18px",
                }}
              >
                {activeAd.subline}
              </div>

              {/* 5-second countdown bar */}
              <div
                style={{
                  width: "100%",
                  maxWidth: "280px",
                  height: "8px",
                  borderRadius: "999px",
                  backgroundColor: "rgba(255, 255, 255, 0.16)",
                  overflow: "hidden",
                  marginBottom: "10px",
                }}
              >
                <div
                  style={{
                    width: `${Math.min(100, ((activeAd.duration - activeAd.remaining) / activeAd.duration) * 100)}%`,
                    height: "100%",
                    backgroundColor:
                      activeAd.kind === "rewarded_revive"
                        ? "#38bdf8"
                        : "#f59e0b",
                    transition: "width 0.1s linear",
                  }}
                />
              </div>

              <div
                style={{
                  fontSize: "13px",
                  color: "#a8a29e",
                  marginBottom: "14px",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {activeAd.kind === "rewarded_revive"
                  ? `Reviving in ${Math.ceil(activeAd.remaining)}s...`
                  : `Resuming in ${Math.ceil(activeAd.remaining)}s...`}
              </div>

              {activeAd.kind === "interstitial" &&
                activeAd.duration - activeAd.remaining >=
                  activeAd.skippableAfter && (
                  <button
                    type="button"
                    onClick={() => finishActiveAd(true)}
                    style={{
                      padding: "8px 16px",
                      borderRadius: "999px",
                      border: "1px solid rgba(255, 255, 255, 0.35)",
                      backgroundColor: "rgba(255, 255, 255, 0.12)",
                      color: "#fafaf9",
                      fontSize: "13px",
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    Skip Ad Early (−2 Tolerance)
                  </button>
                )}

              <div
                style={{
                  marginTop: "12px",
                  fontSize: "11px",
                  color: "#78716c",
                }}
              >
                {activeAd.reason}
              </div>
            </div>
          )}
          {introStep >= 0 && (
            <div
              onPointerDown={(e: PointerEvent<HTMLDivElement>) => {
                if (e.target instanceof HTMLElement && e.target.closest("button")) return;
                e.preventDefault();
                advanceIntro();
              }}
              style={{
                position: "relative", display: "flex", alignItems: "stretch",
                gap: "10px", padding: "10px 12px 12px",
                backgroundColor: "#17111f", cursor: "pointer",
                touchAction: "manipulation",
              }}
            >
              <div
                aria-live="polite"
                data-intro-step={introStep}
                style={introStep === INTRO_CAPTIONS.length ? {
                  flex: 1, minHeight: "56px", display: "flex", alignItems: "center",
                  color: "#e7e5e4", fontFamily: COMIC_FONT, fontSize: "14px", fontWeight: 700,
                } : {
                  flex: 1, minWidth: 0, minHeight: "56px",
                  display: "flex", alignItems: "center", justifyContent: "center",
                  boxSizing: "border-box", padding: "8px 12px",
                  textAlign: "center", textTransform: "none",
                  fontFamily: COMIC_FONT, fontWeight: 900,
                  fontSize: "clamp(17px, 3.2vw, 25px)", lineHeight: 1.15,
                  color: "#17111c",
                  backgroundColor: introStep === 5 || introStep === 6 ? "#ecfeff" : "#fde68a",
                  border: "3px solid #100c14",
                  boxShadow: introStep === 5 || introStep === 6 ? "3px 3px 0 #22d3ee" : "3px 3px 0 #000000",
                  transform: introStep % 2 === 0 ? "rotate(-0.4deg)" : "rotate(0.4deg)",
                }}
              >
                {introStep < INTRO_CAPTIONS.length
                  ? INTRO_CAPTIONS[introStep]
                  : "Tap to continue to the title screen."}
              </div>
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "4px" }}>
                <button
                  type="button"
                  onClick={(e: MouseEvent<HTMLButtonElement>) => {
                    e.stopPropagation();
                    finishIntro();
                  }}
                  style={{
                    padding: "8px 13px", minHeight: "40px", borderRadius: "4px",
                    border: "2px solid #17111c", backgroundColor: "#fbbf24",
                    color: "#17111c", boxShadow: "3px 3px 0 #000000",
                    fontFamily: COMIC_FONT, fontSize: "14px", fontWeight: 900,
                    cursor: "pointer", touchAction: "manipulation",
                  }}
                >
                  Skip ▸
                </button>
                <span aria-hidden="true" style={{ color: "#e7e5e4", fontFamily: COMIC_FONT, fontSize: "11px", fontWeight: 800 }}>
                  {introStep < INTRO_CAPTIONS.length ? (introStep + 1) + " / 8" : " "}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Dedicated One-Button Flip & Dash Thumb Bar + Scarcity Revive Offer */}
        {status === "gameover" && canRevive ? (
          <div
            style={{
              marginTop: "12px",
              display: "flex",
              gap: "10px",
              flexWrap: "wrap",
            }}
          >
            <button
              type="button"
              onClick={startRewardedReviveAd}
              style={{
                flex: "1 1 200px",
                padding: "16px 14px",
                borderRadius: "12px",
                border: "none",
                backgroundColor: "#0284c7",
                color: "#ffffff",
                fontSize: "15px",
                fontWeight: 700,
                cursor: "pointer",
                touchAction: "none",
              }}
            >
              {nearRecord
                ? "WATCH 5s AD TO SAVE RECORD RUN (1/1)"
                : "WATCH 5s AD TO REVIVE (1/1)"}
            </button>
            <button
              type="button"
              onClick={requestRetryWithAdDirector}
              style={{
                flex: "0 1 160px",
                padding: "16px 14px",
                borderRadius: "12px",
                border: `1px solid ${theme.border.default}`,
                backgroundColor: theme.fill.secondary,
                color: theme.text.primary,
                fontSize: "15px",
                fontWeight: 600,
                cursor: "pointer",
                touchAction: "none",
              }}
            >
              SKIP &amp; RETRY
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={status === "ad"}
            onPointerDown={handleControlPointerDown}
            style={{
              marginTop: "12px",
              width: "100%",
              padding: "16px",
              borderRadius: "12px",
              border: `1px solid ${theme.border.default}`,
              backgroundColor: theme.fill.primary,
              color: theme.text.onPrimary,
              opacity: status === "ad" ? 0.55 : 1,
              fontSize: "15px",
              fontWeight: 600,
              letterSpacing: "0.02em",
              cursor: status === "ad" ? "default" : "pointer",
              touchAction: "none",
              userSelect: "none",
              WebkitUserSelect: "none",
              WebkitTapHighlightColor: "transparent",
            }}
          >
            {introStep >= 0
              ? (introStep === INTRO_CAPTIONS.length ? "TAP FOR TITLE" : "TAP FOR NEXT PANEL")
              : status === "playing"
              ? "TAP TO FLIP & DASH"
              : status === "gameover"
                ? "TAP TO RETRY"
                : status === "ad"
                  ? "PLAYING 5s DUMMY AD..."
                  : "TAP TO START"}
          </button>
        )}

        <div
          style={{
            marginTop: "10px",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
            fontSize: "13px",
            color: theme.text.secondary,
          }}
        >
          <span>
              Bait NYX&apos;s shadow, then tap, click, or press Space to flip &amp; dash before
            the fist slams or the lightning strikes.
          </span>
          <button
            type="button"
            onClick={() => setShowDirector((v: boolean) => !v)}
            style={{
              padding: "5px 10px",
              borderRadius: "8px",
              border: `1px solid ${theme.border.default}`,
              backgroundColor: theme.fill.secondary,
              color: theme.text.primary,
              fontSize: "12px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {showDirector ? "Hide Ad & Pacing Director" : "Show Ad & Pacing Director"}
          </button>
        </div>

        {/* Collapsible Block Blast-Style Ad & Pacing Director Inspector */}
        {showDirector && (
          <div
            style={{
              marginTop: "12px",
              padding: "14px",
              borderRadius: "12px",
              border: `1px solid ${theme.border.default}`,
              backgroundColor: theme.bg.elevated,
              fontSize: "12px",
              color: theme.text.secondary,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: "10px",
              }}
            >
              <strong style={{ color: theme.text.primary, fontSize: "13px" }}>
                Ad &amp; Pacing Director (Simulated)
              </strong>
              <button
                type="button"
                onClick={() => updateDirector({ ...DEFAULT_DIRECTOR })}
                style={{
                  padding: "4px 9px",
                  borderRadius: "6px",
                  border: `1px solid ${theme.border.default}`,
                  backgroundColor: theme.fill.secondary,
                  color: theme.text.primary,
                  fontSize: "11px",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                Reset New-Player Stats
              </button>
            </div>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(135px, 1fr))",
                gap: "8px",
              }}
            >
              <div>
                <div style={{ color: theme.text.tertiary }}>Completed Runs</div>
                <div style={{ color: theme.text.primary, fontWeight: 600 }}>
                  {director.gamesPlayed}{" "}
                  {director.gamesPlayed < GRACE_PERIOD_RUNS
                    ? `(Grace: ${GRACE_PERIOD_RUNS - director.gamesPlayed} ad-free left)`
                    : "(Ads active)"}
                </div>
              </div>
              <div>
                <div style={{ color: theme.text.tertiary }}>Active Recipe</div>
                <div style={{ color: theme.text.primary, fontWeight: 600 }}>
                  {formatRecipeName(activeRecipe)}
                </div>
              </div>
              <div>
                <div style={{ color: theme.text.tertiary }}>Ad Tolerance</div>
                <div style={{ color: theme.text.primary, fontWeight: 600 }}>
                  {director.adTolerance} / 20{" "}
                  {director.adTolerance < 5 ? "(Light slot)" : "(Standard)"}
                </div>
              </div>
              <div>
                <div style={{ color: theme.text.tertiary }}>Fail Streak</div>
                <div style={{ color: theme.text.primary, fontWeight: 600 }}>
                  {director.failStreak}{" "}
                  {director.failStreak >= 2 ? "(Ease active)" : "(Normal)"}
                </div>
              </div>
              <div>
                <div style={{ color: theme.text.tertiary }}>Dummy Ads Shown</div>
                <div style={{ color: theme.text.primary, fontWeight: 600 }}>
                  {director.interstitialsShown} Interstitial •{" "}
                  {director.revivesWatched} Revive
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
