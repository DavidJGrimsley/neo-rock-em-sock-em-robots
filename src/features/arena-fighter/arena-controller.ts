import exportedManifest from '../../../assets/arena/fighter-animation-manifest.json' with { type: 'json' };
import combatManifest from '../../../assets/arena/combat-animation-manifest.json' with { type: 'json' };
import collisionData from '../../../assets/arena/combat-collision-data.json' with { type: 'json' };
import {
  canFighterAttack,
  canFighterBeHit,
  launchLift,
  hopLift,
  settlingLift,
  distance,
  facing,
  forward,
  inCone,
  pathTravel,
  type ArenaPoint,
} from './arena-combat-motion.ts';
import { sweptContact, sweptPointContact, type ContactPose } from './arena-contact.ts';
import { arenaLinearMovement, arenaMovement } from './arena-movement.ts';

// The manifest is the exported motion contract, not executable Unreal montage logic.
interface AnimationManifest {
  clips: { name: string; durationSeconds: number; loopRecommended: boolean }[];
  combo: { clip: string; durationSeconds: number; hitCheckSeconds: number }[];
}
const manifest: AnimationManifest = {
  ...exportedManifest,
  clips: [...exportedManifest.clips, ...combatManifest.clips],
};

export type FighterId = 'blue' | 'red';
export type AttackKind = 'punch' | 'uppercut';
export type Movement = 'advance' | 'strafeLeft' | 'strafeRight';
export interface AnalogMovement {
  advance: number;
  strafe: number;
}
export interface HeadEvasionInput {
  duck: boolean;
  weave: boolean;
  outOfBounds?: boolean;
}
/**
 * Hook for future general dash stamina (Stage 06+).
 * Stage 05 / Phone AR keep `dashStaminaCost = 0`; `guardStamina` belongs exclusively to blocking
 * unless `staminaUnifiedEnabled` is true, in which case dash spends `dashStaminaCost` from it.
 */
export interface DashStaminaHook {
  canAfford?: (fighter: FighterId, cost: number) => boolean;
  spend?: (fighter: FighterId, cost: number) => void;
}
export type CombatCommand = AttackKind | 'block-down' | 'block-up' | 'jump-back';
export type GuardState = 'off' | 'raising' | 'holding' | 'lowering' | 'exhausted';
export type ArenaPhase = 'setup' | 'fighting' | 'paused' | 'ending' | 'ended';
export type FighterMode =
  | 'idle'
  | 'walk'
  | 'attack'
  | 'hit'
  | 'launch'
  | 'landing'
  | 'defeat'
  | 'defeated'
  | 'victory'
  | 'guard'
  | 'guard-exit'
  | 'guard-break'
  | 'hop'
  | 'settling';
export type ArenaAsset = 'arena' | 'blue' | 'red';

const arenaHorizontalScale = 1.25;

export const ARENA_RULES = {
  health: 100,
  punchDamage: 8,
  uppercutDamage: 15,
  punchStringLength: 3,
  uppercutWindow: 0.45,
  punchDefenseLock: 0.2,
  counterpunchRecovery: 0.35,
  counterpunchBuffer: 0.15,
  punchRest: 0.6,
  punchActiveEnd: 0.367,
  uppercutActiveEnd: 0.547,
  contactTolerance: 0.001,
  uppercutReach: 0.06,
  uppercutLunge: 0.03,
  uppercutStepStart: 0.1,
  uppercutStepEnd: 0.4,
  punchHitstop: 0.035,
  uppercutHitstop: 0.07,
  blockHitstop: 0.02,
  punchCone: 20,
  uppercutCone: 30,
  guardStartup: 0.1,
  guardExit: 0.1,
  guardSpeed: 0.4,
  guardCapacity: 100,
  guardDrain: 15,
  guardPunchCost: 30,
  guardRegen: 35,
  guardRegenDelay: 0.6,
  guardMinimum: 25,
  guardRecovery: 0.65,
  guardCone: 90,
  hopTravel: 0.06,
  hopMinimum: 0.01,
  hopHeight: 0.025,
  hopPreparation: 2 / 30,
  hopFlight: 8 / 30,
  hopDuration: 0.4,
  hopRecovery: 0.25,
  dashEnabled: false,
  dashTravel: 0.06,
  dashMinimum: 0.01,
  dashDuration: 0.24,
  dashRecovery: 0.25,
  dashStaminaCost: 0,
  staminaUnifiedEnabled: false,
  headEvasionEnabled: false,
  evadeDuration: 0.75,
  evadeCooldown: 0.35,
  settleDuration: 0.1,
  cpuGuardReaction: 0.15,
  spawn: 0.095,
  boundary: 0.14 * arenaHorizontalScale,
  separation: 0.055,
  reach: 0.085,
  speed: 0.08,
  stableTracking: 0.5,
  cpuFirstDelay: 0.5,
  cpuRecovery: 0.4,
  cpuReaction: 0.27,
  cpuRangeMargin: 0.004,
  cpuPreferredRange: 0.07,
  cpuMinimumRange: 0.06,
  cpuRewardReaction: 0.2,
  launchDuration: 0.8,
  launchHeight: 0.18,
  victoryRepeats: 2,
  cpuEnabled: true,
  stableFacing: false,
  // Opt-in Quest motion combat feel (Phone AR & multiplayer leave false).
  combatFeelEnabled: false,
  lightHitLock: 0.34,
  mediumHitLock: 0.56,
  heavyStaggerDuration: 0.92,
  guardBreakStaggerDuration: 0.85,
  poiseMax: 100,
  poisePunchDamage: 34,
  poiseUppercutDamage: 70,
  poiseRecoveryPerSec: 28,
  poiseRecoveryDelay: 0.85,
  antiStunlockWindow: 1.8,
  antiStunlockMaxChain: 3,
  antiStunlockHyperArmor: 1.1,
  reactionRecoilTravel: 0,
  dodgeCounterWindow: 0.85,
  dodgeCounterDamageMultiplier: 1.35,
  // Opt-in Quest readable CPU combat state machine (Phone AR & multiplayer leave false).
  cpuStateMachineEnabled: false,
  cpuMaxSpeedRatio: 0.78,
  cpuHoldRangeTolerance: 0.012,
  cpuHoldWindowMin: 0.32,
  cpuHoldWindowMax: 0.62,
  cpuTelegraphPunchWindow: 0.48,
  cpuTelegraphUppercutWindow: 0.65,
  cpuRecoveryWindow: 0.62,
  cpuResetWindow: 0.45,
  cpuRetreatChance: 0.35,
  cpuGuardChance: 0.32,
  cpuPauseChance: 0.33,
  cpuFeintChance: 0.15,
  cpuRequireFov: true,
  cpuFovHalfDeg: 68,
  cpuTurnDegPerSec: 180,
};

type ArenaRules = typeof ARENA_RULES & {
  questImmediateBlueContact?: boolean;
  cpuGuardHoldSeconds?: number;
  questPunchComboChainAt?: number;
  questLiveGloveContact?: boolean;
  questGloveContactRadius?: number;
  /** Visible threats between reactive blocks. Absent means today's every 3rd. Floor is 2. */
  cpuBlockThreatStride?: number;
  /** Visible threats between uppercut hop-backs. Absent means today's every 4th. Floor is 2. */
  cpuEvadeThreatStride?: number;
  /** Chance a variety retreat becomes a stamina dash. Absent or 0 keeps hop-back only. */
  cpuDashOnRetreat?: number;
  /** Chance a non-blocking punch reaction becomes a stamina dash. Absent or 0 is no dash. */
  cpuReactiveDashChance?: number;
  cpuWalkSlowRatio?: number;
  cpuWalkFastRatio?: number;
  /** 1 or absent keeps cpuMaxSpeedRatio. 0 uses the fast ratio. A fraction samples per state entry. */
  cpuWalkSlowChance?: number;
  /** False skips the VictoryUppercut finisher after a match win. Absent keeps it. */
  victoryFinisher?: boolean;
  /**
   * A first-person winner whose celebration the local player cannot see. That winner skips
   * Victory clips, so the KO ends once the loser is down plus `koHoldSeconds`.
   */
  hiddenVictor?: FighterId;
  /** Hold on the downed loser before a hidden victor's KO presentation ends. */
  koHoldSeconds?: number;
  /** Seconds after a KO before rematch or the next round can be confirmed. Absent means 2. */
  resultUnlockSeconds?: number;
  /**
   * Visible winner celebration needed before results. The clip keeps playing to its end
   * behind the result card. Absent waits for every Victory play and the finisher.
   */
  victoryRevealSeconds?: number;
} & ArenaCpuStyleRules;

/**
 * Optional proactive CPU behaviour (Quest Normal and Hard). Every field absent or 0 keeps the
 * reactive-only CPU exactly as before, including its random-number sequence.
 */
export interface ArenaCpuStyleRules {
  /** Chance per tactical decision in reach to hold a proactive guard (shell). */
  cpuShellChance?: number;
  /** Longest proactive shell. Each shell ends in a counter attempt, so it cannot turtle. */
  cpuShellSeconds?: number;
  /** Shell or cover only while stamina is above this, so the CPU avoids its own guard break. */
  cpuShellStaminaFloor?: number;
  /** Chance to cover up with a guard as a hit reaction ends. */
  cpuCoverChance?: number;
  /** Chance a blocked punch drops the guard early into a counter. */
  cpuCounterChance?: number;
  /** Idle windup before a counter or whiff punish. The attack clip windup still follows. */
  cpuCounterWindow?: number;
  /** Blocked punches absorbed before a shell may counter. Absent means 1. */
  cpuCounterAfterBlocks?: number;
  /** Chance each landed or blocked CPU punch continues the string. */
  cpuComboChance?: number;
  /** Most punches in one CPU string. */
  cpuComboMax?: number;
  /** Idle windup between punches of one string. */
  cpuComboWindow?: number;
  /** Chance to sidestep when the player's uppercut opens, or after a CPU string. */
  cpuSidestepChance?: number;
  /** Chance to punish a whiffed player attack. */
  cpuWhiffPunishChance?: number;
  /** CPU-only anti-stunlock chain length. Absent uses antiStunlockMaxChain. */
  cpuStunChainMax?: number;
  /** While anti-stunlock armor is up, skip recovery and counter at once. */
  cpuArmorCounter?: boolean;
}

export type ArenaAttackQueueStatus = 'applied' | 'buffered' | 'dropped';
export type ArenaAttackResolution =
  'pending' | 'hit' | 'blocked' | 'guard-break' | 'evaded' | 'missed';
export type ArenaAttackDropReason =
  | 'inactive'
  | 'guard-held'
  | 'staggered'
  | 'recovery'
  | 'rest'
  | 'uppercut-locked'
  | 'buffer-full'
  | 'interrupted'
  | 'expired';
export interface ArenaAttackOutcome {
  id: number;
  fighter: FighterId;
  kind: AttackKind;
  hand: 'L' | 'R' | null;
  roundId: number;
  timeSeconds: number;
  distanceAtRequest: number;
  queueStatus: ArenaAttackQueueStatus;
  dropReason?: ArenaAttackDropReason;
  resolution: ArenaAttackResolution;
  resolutionTimeSeconds?: number;
  distanceAtResolution?: number;
}

// GLB already rotates its source mesh into Y-up. Its base is at Y=-0.14273847.
// Largest horizontal span=1.139190018m; the fighting floor is at about Y=-0.027.
// Enlarge only X/Z from 60cm to 75cm, preserving the base and fighting floor height.
export const ARENA_LAYOUT = {
  arenaScale: 0.6 / 1.1391900181770325,
  arenaHorizontalScale,
  arenaBaseOffset: 0.14273847315734003 * (0.6 / 1.1391900181770325),
  floorHeight: (0.14273847315734003 - 0.027) * (0.6 / 1.1391900181770325),
  fighterScale: 0.12 / 1.59857170559,
  footOffset: 0.00106792559 * (0.12 / 1.59857170559),
};

export const ARENA_CLIPS = manifest.clips.map((clip) => clip.name);
const clipDuration = (name: string) => {
  const clip = manifest.clips.find((candidate) => candidate.name === name);
  if (!clip) throw new Error(`Missing fighter clip: ${name}`);
  return clip.durationSeconds;
};
const ids: FighterId[] = ['blue', 'red'];
const epsilon = 1e-7;
/** Continuous strafe/advance required before BlockHold yields to a guard locomotion clip. */
const GUARD_CLIP_DWELL_S = 0.16;
/** Red CPU walk clips follow displayed-axis displacement, with start/stop hysteresis. */
const CPU_LOCO_START_SPEED = 0.012;
const CPU_LOCO_STOP_SPEED = 0.006;
const CPU_LOCO_SWITCH_DWELL_S = 0.15;
/** Exponential pursuit gain (1/s). The per-frame step is still capped by cpuTurnDegPerSec. */
const CPU_YAW_SLEW_GAIN = 6;
const wrap180 = (degrees: number) => ((((degrees + 180) % 360) + 360) % 360) - 180;
function slewYaw(current: number, desired: number, dt: number, maxDegPerSec: number) {
  const diff = wrap180(desired - current);
  if (Math.abs(diff) <= epsilon) return wrap180(desired);
  const maxStep = Math.max(0, maxDegPerSec) * Math.max(0, dt);
  const step = diff * (1 - Math.exp(-CPU_YAW_SLEW_GAIN * Math.max(0, dt)));
  const capped = Math.abs(step) > maxStep ? Math.sign(diff) * maxStep : step;
  return wrap180(current + capped);
}
const attackTimings = new Map(manifest.combo.map((entry) => [entry.clip, entry]));
function attackTiming(clip: string) {
  const timing = attackTimings.get(clip);
  if (!timing) throw new Error(`Missing fighter attack timing: ${clip}`);
  return timing;
}
const collisionClips = collisionData.clips as Record<
  string,
  { frames?: readonly unknown[] } | undefined
>;
function collisionClipAvailable(name: string) {
  const frames = collisionClips[name]?.frames;
  return Array.isArray(frames) && frames.length > 0;
}

interface Attack {
  kind: AttackKind;
  elapsed: number;
  duration: number;
  hitAt: number;
  hitChecked: boolean;
  hand: 'L' | 'R';
  step: number;
  direction: ArenaPoint;
  yaw: number;
  outcomeId?: number;
  immediateSwept?: boolean;
  liveGloveCheckedNs?: number;
}
export type CpuAiState =
  | 'approach'
  | 'hold-range'
  | 'telegraph'
  | 'attack'
  | 'recover'
  | 'reset'
  | 'hit-react'
  | 'stagger'
  | 'guard'
  | 'defeated';

export interface ArenaImpact {
  id: number;
  kind: AttackKind;
  hand: 'L' | 'R';
  x: number;
  z: number;
  y: number;
  outcome: 'hit' | 'blocked' | 'guard-break';
  heavy?: boolean;
  counter?: boolean;
  damage?: number;
  staggerDuration?: number;
  clip?: string;
}
interface Fighter {
  health: number;
  x: number;
  z: number;
  yaw: number;
  lift: number;
  mode: FighterMode;
  clip: string;
  animationId: number;
  elapsed: number;
  punchProgress: number;
  uppercutIndex: number;
  attack: Attack | null;
  buffered: AttackKind | 'jump-back' | null;
  staggerUntil: number;
  punchReadyAt: number;
  punchRestUntil: number;
  counterpunchBuffered: boolean;
  counterpunchUntil: number;
  uppercutWindowUntil: number;
  rewardAt: number;
  impact: ArenaImpact | null;
  poise: number;
  poiseRecoveryAt: number;
  hyperArmorUntil: number;
  stunChainCount: number;
  stunWindowResetAt: number;
  dodgeCounterUntil: number;
  lightHitReaction: boolean;
  guardStamina: number;
  staminaExhausted: boolean;
  guardState: GuardState;
  guardHeld: boolean;
  guardNeedsRelease: boolean;
  guardElapsed: number;
  guardRecoveryRemaining: number;
  guardRegenAt: number;
  hopReadyAt: number;
  hop: { start: ArenaPoint; direction: ArenaPoint; travel: number } | null;
  dashReadyAt: number;
  dash: {
    direction: ArenaPoint;
    travel: number;
    moved: number;
    elapsed: number;
    clip: string;
  } | null;
  evadingPose: boolean;
  evadeOutOfBounds: boolean;
  evadeArmed: boolean;
  evadeUntil: number;
  evadeCooldownUntil: number;
  bufferedHand: 'L' | 'R' | null;
  evadeHits: { id: number; attacker: FighterId; kind: AttackKind; hand: 'L' | 'R' }[];
  motionInitialLift: number;
}

export interface QuestCombatTelemetry {
  distance: number;
  reach: number;
  uppercutReach: number;
  maxHealth: number;
  guardCapacity: number;
  headEvasionEnabled: boolean;
  blueCombatYaw: number;
  bearingToRed: number;
  evadeActive: boolean;
  evadeRemaining: number;
  evadeCooldownRemaining: number;
  evadeOutOfBounds: boolean;
  evadingPose: boolean;
  evadeArmed: boolean;
  dodgeCounterRemaining: number;
  redAiState: CpuAiState;
  redTelegraph: { kind: AttackKind; hand: 'L' | 'R'; remaining: number } | null;
  redAttacking: {
    kind: AttackKind;
    hand: 'L' | 'R';
    elapsed: number;
    hitAt: number;
    hitChecked: boolean;
  } | null;
  blueStaminaExhausted: boolean;
  redStaminaExhausted: boolean;
  redGuardStamina: number;
}

export interface FighterView {
  health: number;
  mode: FighterMode;
  clip: string;
  animationId: number;
  punchProgress: number;
  uppercutReady: boolean;
  uppercutWindowRemaining: number;
  motionElapsed: number;
  impact: ArenaImpact | null;
  guardStamina: number;
  staminaExhausted?: boolean;
  guardState: GuardState;
  guardHeld: boolean;
  pendingBlock: boolean;
  counterpunchBuffered: boolean;
  defenseLockRemaining: number;
  punchRecoveryRemaining: number;
  punchRestRemaining: number;
  canPunch: boolean;
  canUppercut: boolean;
  guardRecoveryRemaining: number;
  canBlock: boolean;
  canJumpBack: boolean;
  motionInitialLift: number;
}
export interface ArenaSnapshot {
  sessionToken: number | null;
  roundId: number;
  phase: ArenaPhase;
  blue: FighterView;
  red: FighterView;
  assetsLoaded: number;
  placementVersion: number;
  placed: boolean;
  canReady: boolean;
  canResume: boolean;
  canRematch: boolean;
  canAttack: boolean;
  animationsRunning: boolean;
  impactPauseRemaining: number;
  message: string;
  error: string | null;
  outcome: FighterId | 'draw' | null;
  arenaYaw: number;
  blueStartsLeft: boolean;
  preview: { fighter: FighterId; clip: string } | null;
  fps: number | null;
  frameSamples: number;
}
export interface FighterTransform {
  x: number;
  z: number;
  lift: number;
  yaw: number;
}

export function sanitizeAnalogMovement(input: AnalogMovement): AnalogMovement {
  const advance = Number.isFinite(input.advance) ? input.advance : 0;
  const strafe = Number.isFinite(input.strafe) ? input.strafe : 0;
  const mag = Math.hypot(advance, strafe);
  if (mag <= 1) return { advance: advance === 0 ? 0 : advance, strafe: strafe === 0 ? 0 : strafe };
  return { advance: advance / mag, strafe: strafe / mag };
}

/** Owns every gameplay event. Native callbacks only supply readiness, never damage. */
export class ArenaController {
  private rules: ArenaRules;
  private random: () => number;
  private fighters: Record<FighterId, Fighter>;
  private listeners = new Set<() => void>();
  private snapshot!: ArenaSnapshot;
  private snapshotKey = '';
  private token = 0;
  private roundId = 0;
  private animationSequence = 0;
  private impactSequence = 0;
  private impactPauseRemaining = 0;
  private victoryPlays = 0;
  private fullVictory = true;
  private koHold = 0;
  private celebration = 0;
  private attached = false;
  private landscape = false;
  private tracking = false;
  private stableTime = 0;
  private placed = false;
  private virtualReady = false;
  private placementVersion = 0;
  private assets = new Set<ArenaAsset>();
  private phase: ArenaPhase = 'setup';
  private resumePhase: 'fighting' | 'ending' = 'fighting';
  private clock = 0;
  private outcome: FighterId | 'draw' | null = null;
  private knockoutAttackKind: AttackKind | null = null;
  private finisherRemaining = 0;
  private finisherCpuEnabled = false;
  private finisherDazeYaw = 0;

  getFinisherRemaining = () => this.finisherRemaining;
  getKnockoutAttackKind = () => this.knockoutAttackKind;
  startVictoryFinisher = () => {
    if (this.phase !== 'ending' || this.outcome !== 'blue') return false;
    this.finisherRemaining = 5;
    this.finisherCpuEnabled = this.rules.cpuEnabled;
    this.setCpuEnabled(false);
    this.phase = 'fighting';
    this.outcome = null;
    const opponent = this.fighters.red;
    opponent.health = 1;
    opponent.staggerUntil = Infinity;
    this.finisherDazeYaw = opponent.yaw;
    // Idle with a partial HitFront reel, baked as one seamless loop with matching contact boxes.
    this.setAnimation(opponent, 'hit', 'HitFrontDazed', true);
    this.grantUppercutOpening('blue', 5);
    this.publish();
    return true;
  };
  private error: string | null = null;
  private held = {
    blue: { advance: false, strafeLeft: false, strafeRight: false },
    red: { advance: false, strafeLeft: false, strafeRight: false },
  };
  private analog: Record<FighterId, AnalogMovement | null> = { blue: null, red: null };
  private dashStaminaHook?: DashStaminaHook;
  private tutorialFloorHealth = 0;
  private blueStartsLeft = true;
  private arenaYaw = 0;
  private cpuAttackAt: number | null = null;
  private cpuRecoveryUntil = 0;
  private cpuAttacks = 0;
  private cpuObservedAttack: number | null = null;
  private cpuReactAt = 0;
  private cpuThreats = 0;
  private cpuGuardUntil = 0;
  private cpuDefenseDone = false;
  private cpuReactiveDashRolled = false;
  private cpuWalkScale = 0.78;
  private cpuAiState: CpuAiState = 'approach';
  private cpuStateUntil = 0;
  private cpuStrafeDir = 1;
  private cpuNonAttackStreak = 0;
  private cpuShellActive = false;
  private cpuShellRollAt = 0;
  private cpuSidestepRollAt = 0;
  private cpuCounterQueued = false;
  private cpuComboQueued = false;
  private cpuComboWindup = false;
  private cpuWhiffQueued = false;
  private cpuStringCount = 0;
  private cpuShellBlocks = 0;
  /** Style counters only. Easy never sets it, so Easy tells do not step in. */
  private cpuCloseOnTell = false;
  /** Clock when Blue's last swing ended. 0 while a swing is active or before the first one. */
  private cpuBlueQuietSince = 0;
  private cpuBlueSawAttack = false;
  /** After a shell, step in and take the hits that arm a punch-through counter. */
  private cpuBrawling = false;
  private cpuDisengagePending = false;
  private cpuTelegraph: {
    kind: AttackKind;
    hand: 'L' | 'R';
    until: number;
    committedYaw: number;
    feinted: boolean;
  } | null = null;
  private cpuLockedAttackYaw: number | null = null;
  private guardMoveSeconds: Record<FighterId, number> = { blue: 0, red: 0 };
  private redLocoCandidate: string | null = null;
  private redLocoCandidateSeconds = 0;
  private attackOutcomeSequence = 0;
  private attackOutcomes: ArenaAttackOutcome[] = [];
  private bufferedOutcomeId: Record<FighterId, number | null> = { blue: null, red: null };
  private blueGloveTrack: Record<
    'L' | 'R',
    { point: [number, number, number]; capturedNs: number }[]
  > = { L: [], R: [] };
  private blueGloveRoundId = -1;
  private blueGloveEpoch: number | null = null;
  private blueGloveFloorNs: Record<'L' | 'R', number> = { L: 0, R: 0 };
  /** Quest-only. Phone AR leaves this undefined so attack clips stay on the stock names. */
  private questAttackClipSuffix?: string;
  /** Added only to Quest uppercut sweeps. Phone AR stays at `contactTolerance`. */
  private uppercutContactPadding = 0;
  private redRecoil: { direction: ArenaPoint; travel: number; elapsed: number } | null = null;
  private preview: { fighter: FighterId; clip: string; elapsed: number } | null = null;
  private frameTotal = 0;
  private frameSamples = 0;
  private fps: number | null = null;

  constructor(rules: Partial<ArenaRules> = {}, random: () => number = Math.random) {
    const questRules = rules as Partial<ArenaRules> & {
      questAttackClipSuffix?: string;
      uppercutContactPadding?: number;
    };
    this.questAttackClipSuffix = questRules.questAttackClipSuffix === '_Q' ? '_Q' : undefined;
    const padding = questRules.uppercutContactPadding;
    this.uppercutContactPadding =
      typeof padding === 'number' && Number.isFinite(padding) ? padding : 0;
    this.rules = { ...ARENA_RULES, ...rules };
    this.cpuWalkScale = this.rules.cpuMaxSpeedRatio;
    this.random = random;
    this.fighters = {
      blue: this.newFighter(-this.rules.spawn),
      red: this.newFighter(this.rules.spawn),
    };
    this.publish();
  }

  getSnapshot = () => this.snapshot;
  isReady = () => this.prerequisites();
  hasNormalTracking = () => this.tracking;
  isVirtualReady = () => this.virtualReady;
  isDashing = (id: FighterId = 'blue') => this.fighters[id].dash !== null;
  isEvading = (id: FighterId = 'blue') => {
    const f = this.fighters[id];
    return (
      this.rules.headEvasionEnabled &&
      this.phase === 'fighting' &&
      f.evadingPose &&
      !f.evadeOutOfBounds &&
      f.evadeUntil > 0 &&
      this.clock < f.evadeUntil + epsilon &&
      !['hit', 'launch', 'landing', 'hop', 'settling', 'guard', 'guard-break'].includes(f.mode) &&
      !f.guardHeld &&
      f.guardState === 'off'
    );
  };
  setDashStaminaHook = (hook?: DashStaminaHook) => {
    this.dashStaminaHook = hook;
  };
  setCpuEnabled = (enabled: boolean) => {
    this.rules = { ...this.rules, cpuEnabled: enabled };
    if (!enabled) {
      this.cpuAttackAt = null;
      this.cpuTelegraph = null;
      this.cpuLockedAttackYaw = null;
      if (this.fighters.red.guardHeld) this.block(false, 'red');
    }
    this.publish();
  };
  setTutorialFloorHealth = (minHealth: number) => {
    this.tutorialFloorHealth = Math.max(0, minHealth);
  };
  resetFightersForSparring = () => {
    this.tutorialFloorHealth = 0;
    for (const id of ['blue', 'red'] as const) {
      const f = this.fighters[id];
      f.health = this.rules.health;
      f.guardStamina = this.rules.guardCapacity;
      f.staminaExhausted = false;
      f.guardNeedsRelease = false;
      f.guardRegenAt = 0;
      f.poise = this.rules.poiseMax;
      this.clearReward(f);
    }
    this.publish();
  };
  grantUppercutOpening = (id: FighterId, durationSeconds: number) => {
    const f = this.fighters[id];
    f.punchProgress = this.rules.punchStringLength;
    f.rewardAt = this.clock;
    f.uppercutWindowUntil = Math.max(f.uppercutWindowUntil, this.clock + durationSeconds);
    f.punchRestUntil = 0;
    this.publish();
  };
  setVictoryCelebration = (matchVictory: boolean) => {
    if (this.phase === 'ending' && this.victoryPlays === 0) this.fullVictory = matchVictory;
  };
  pauseRound = () => {
    this.pause();
    this.publish();
  };
  // Prepare the next round without letting combat run during its countdown.
  prepareRound = () => {
    if (!this.rematch()) return false;
    this.pauseRound();
    return true;
  };
  getSessionToken = () => this.snapshot.sessionToken;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  attachSession = (_sessionId: number) => {
    if (this.attached) this.detachSession(this.token);
    this.token++;
    this.attached = true;
    this.tracking = false;
    this.stableTime = 0;
    this.placed = false;
    this.virtualReady = false;
    this.placementVersion++;
    this.assets.clear();
    this.error = null;
    this.frameTotal = 0;
    this.frameSamples = 0;
    this.fps = null;
    this.publish();
    return this.token;
  };

  detachSession = (token: number) => {
    if (!this.isCurrent(token)) return;
    this.pause();
    this.attached = false;
    this.token++;
    this.placed = false;
    this.virtualReady = false;
    this.tracking = false;
    this.stableTime = 0;
    this.assets.clear();
    this.publish();
  };

  dispose = () => {
    if (this.attached) this.detachSession(this.token);
    this.token++;
    this.clearInput();
  };

  setLandscape = (landscape: boolean) => {
    if (this.landscape === landscape) return;
    this.landscape = landscape;
    if (!landscape) {
      this.stableTime = 0;
      this.clearHeldMovement();
    }
    this.publish();
  };

  setTracking = (token: number, normal: boolean) => {
    if (!this.isCurrent(token) || this.tracking === normal) return;
    this.tracking = normal;
    this.stableTime = 0;
    if (!normal && this.landscape) this.pause();
    this.publish();
  };
  resetTrackingStability = () => {
    this.stableTime = 0;
    this.publish();
  };

  setPlacement = (token: number, placed: boolean) => {
    if (!this.isCurrent(token) || this.placed === placed) return;
    this.placed = placed;
    if (!placed) {
      this.pause();
      this.placementVersion++;
      this.assets.clear();
    }
    this.publish();
  };

  setVirtualReady = (token: number, ready: boolean) => {
    if (!this.isCurrent(token) || this.virtualReady === ready) return;
    this.virtualReady = ready;
    if (!ready && this.landscape) this.pause();
    this.publish();
  };

  assetLoaded = (token: number, version: number, asset: ArenaAsset) => {
    if (!this.isCurrent(token) || version !== this.placementVersion || this.error) return;
    this.assets.add(asset);
    this.publish();
  };

  assetFailed = (token: number, version: number, asset: ArenaAsset) => {
    if (!this.isCurrent(token) || version !== this.placementVersion) return false;
    this.error = `${asset === 'red' ? 'Red fighter' : asset === 'blue' ? 'Blue fighter' : 'Arena'} could not load. Retry the AR scene.`;
    this.pause();
    this.publish();
    return true;
  };

  firstMissingAsset = (): ArenaAsset | undefined =>
    (['arena', 'blue', 'red'] as const).find((asset) => !this.assets.has(asset));

  ready = () => {
    if (this.phase !== 'setup' || !this.prerequisites() || this.preview) return false;
    this.phase = 'fighting';
    this.roundId++;
    this.cpuAttackAt = null;
    this.resetCpuStateMachine();
    this.combatYaw = { blue: null, red: null };
    this.clearQuestGlovePoses();
    this.publish();
    return true;
  };

  resume = () => {
    if (this.phase !== 'paused' || !this.prerequisites()) return false;
    this.phase = this.resumePhase;
    this.cpuAttackAt = null;
    this.resetCpuStateMachine();
    this.combatYaw = { blue: null, red: null };
    this.publish();
    return true;
  };

  rematch = () => {
    if (this.phase !== 'ended' || !this.prerequisites()) return false;
    this.clock = 0;
    this.impactPauseRemaining = 0;
    this.victoryPlays = 0;
    this.outcome = null;
    this.cpuAttacks = 0;
    this.cpuThreats = 0;
    this.cpuObservedAttack = null;
    this.cpuReactAt = 0;
    this.cpuRecoveryUntil = 0;
    const side = this.blueStartsLeft ? -1 : 1;
    this.fighters = {
      blue: this.newFighter(side * this.rules.spawn),
      red: this.newFighter(-side * this.rules.spawn),
    };
    this.clearInput();
    this.phase = 'fighting';
    this.roundId++;
    this.cpuAttackAt = null;
    this.resetCpuStateMachine();
    this.combatYaw = { blue: null, red: null };
    this.clearQuestGlovePoses();
    this.publish();
    return true;
  };

  swapSides = () => {
    if (this.phase !== 'setup' || this.preview) return;
    this.blueStartsLeft = !this.blueStartsLeft;
    this.fighters.blue.x *= -1;
    this.fighters.red.x *= -1;
    for (const id of ids)
      this.fighters[id].yaw = facing(
        this.fighters[id],
        this.fighters[id === 'blue' ? 'red' : 'blue']
      );
    this.publish();
  };

  rotateArena = () => {
    if (this.phase !== 'setup' || this.preview) return;
    this.arenaYaw = (this.arenaYaw + 90) % 360;
    this.publish();
  };

  setMovement = (
    movement: Movement,
    held: boolean,
    roundId = this.roundId,
    id: FighterId = 'blue'
  ) => {
    if (roundId !== this.roundId) return;
    this.held[id][movement] =
      held &&
      this.phase === 'fighting' &&
      this.prerequisites() &&
      !['hop', 'settling', 'launch', 'landing', 'guard-break'].includes(this.fighters[id].mode) &&
      canFighterBeHit(this.fighters[id].mode);
  };

  setAnalogMovement = (
    input: AnalogMovement | null,
    roundId = this.roundId,
    id: FighterId = 'blue'
  ) => {
    if (roundId !== this.roundId) return;
    if (input === null) {
      this.analog[id] = null;
      return;
    }
    const eligible =
      this.phase === 'fighting' &&
      this.prerequisites() &&
      !['hop', 'settling', 'launch', 'landing', 'guard-break'].includes(this.fighters[id].mode) &&
      canFighterBeHit(this.fighters[id].mode);
    this.analog[id] = eligible ? sanitizeAnalogMovement(input) : { advance: 0, strafe: 0 };
  };

  private evadeSequence = 0;
  private combatYaw: Record<FighterId, number | null> = { blue: null, red: null };
  private playerViewYaw: number | null = null;

  private effectiveCombatYaw(id: FighterId) {
    if (id === 'red' && this.rules.cpuStateMachineEnabled && this.cpuLockedAttackYaw !== null) {
      return this.cpuLockedAttackYaw;
    }
    if (this.rules.stableFacing && this.combatYaw[id] !== null) return this.combatYaw[id]!;
    return this.fighters[id].yaw;
  }

  setCombatYaw = (
    yaw: number | null,
    roundId = this.roundId,
    id: FighterId = 'blue',
    viewYaw = yaw
  ) => {
    if (roundId !== this.roundId) return;
    this.combatYaw[id] = yaw !== null && Number.isFinite(yaw) ? yaw : null;
    if (id === 'blue')
      this.playerViewYaw = viewYaw !== null && Number.isFinite(viewYaw) ? viewYaw : null;
  };

  attack = (
    kind: AttackKind,
    id: FighterId = 'blue',
    roundId = this.roundId,
    preferredHand?: 'L' | 'R'
  ) => roundId === this.roundId && this.requestAttack(id, kind, preferredHand);

  command = (
    kind: CombatCommand,
    id: FighterId = 'blue',
    roundId = this.roundId,
    preferredHand?: 'L' | 'R'
  ) => {
    if (roundId !== this.roundId) return false;
    if (kind === 'block-down' || kind === 'block-up') return this.block(kind === 'block-down', id);
    if (kind === 'jump-back') return this.jumpBack(id);
    return this.requestAttack(id, kind, preferredHand);
  };

  takeEvadedHits = (id: FighterId = 'blue') => this.fighters[id].evadeHits.splice(0);

  getAttackOutcomes = (sinceId = 0): ArenaAttackOutcome[] =>
    this.attackOutcomes.filter((entry) => entry.id > sinceId).map((entry) => ({ ...entry }));

  recordDroppedAttack = (
    id: FighterId,
    kind: AttackKind,
    preferredHand: 'L' | 'R' | undefined,
    reason?: ArenaAttackDropReason
  ): ArenaAttackOutcome => {
    const fighter = this.fighters[id];
    const resolvedReason = reason ?? this.classifyDropReason(fighter, kind);
    return this.recordAttackOutcome({
      fighter: id,
      kind,
      hand: preferredHand ?? null,
      roundId: this.roundId,
      timeSeconds: this.clock,
      distanceAtRequest: distance(this.fighters.blue, this.fighters.red),
      queueStatus: 'dropped',
      dropReason: resolvedReason,
      resolution: 'missed',
      resolutionTimeSeconds: this.clock,
      distanceAtResolution: distance(this.fighters.blue, this.fighters.red),
    });
  };

  recordQuestGlovePose = (
    hand: 'L' | 'R',
    point: readonly [number, number, number],
    capturedNs: number,
    roundId: number,
    epoch: number | null
  ) => {
    if (
      !this.rules.questLiveGloveContact ||
      roundId !== this.roundId ||
      epoch === null ||
      !Number.isFinite(epoch) ||
      !Number.isFinite(capturedNs) ||
      !Number.isFinite(point[0]) ||
      !Number.isFinite(point[1]) ||
      !Number.isFinite(point[2])
    ) {
      return;
    }
    if (roundId !== this.blueGloveRoundId || epoch !== this.blueGloveEpoch) {
      this.clearQuestGlovePoses();
      this.blueGloveRoundId = roundId;
      this.blueGloveEpoch = epoch;
    }
    const track = this.blueGloveTrack[hand];
    const last = track.at(-1);
    if (last && capturedNs < last.capturedNs) return;
    track.push({ point: [point[0], point[1], point[2]], capturedNs });
    if (track.length > 32) track.shift();
  };

  clearQuestGlovePoses = () => {
    this.blueGloveTrack = { L: [], R: [] };
    this.blueGloveRoundId = -1;
    this.blueGloveEpoch = null;
    this.blueGloveFloorNs = { L: 0, R: 0 };
  };

  getQuestCombatTelemetry = (): QuestCombatTelemetry => {
    const blue = this.fighters.blue;
    const red = this.fighters.red;
    return {
      distance: distance(blue, red),
      reach: this.rules.reach,
      uppercutReach: this.rules.uppercutReach,
      maxHealth: this.rules.health,
      guardCapacity: this.rules.guardCapacity,
      headEvasionEnabled: this.rules.headEvasionEnabled,
      blueCombatYaw: this.effectiveCombatYaw('blue'),
      bearingToRed: facing(blue, red),
      evadeActive: this.isEvading('blue'),
      evadeRemaining: Math.max(0, blue.evadeUntil - this.clock),
      evadeCooldownRemaining: Math.max(0, blue.evadeCooldownUntil - this.clock),
      evadeOutOfBounds: blue.evadeOutOfBounds,
      evadingPose: blue.evadingPose,
      evadeArmed: blue.evadeArmed,
      dodgeCounterRemaining: this.rules.combatFeelEnabled
        ? Math.max(0, blue.dodgeCounterUntil - this.clock)
        : 0,
      redAiState: this.cpuAiState,
      redTelegraph:
        this.cpuAiState === 'telegraph' && this.cpuTelegraph
          ? {
              kind: this.cpuTelegraph.kind,
              hand: this.cpuTelegraph.hand,
              remaining: Math.max(0, this.cpuTelegraph.until - this.clock),
            }
          : null,
      redAttacking: red.attack
        ? {
            kind: red.attack.kind,
            hand: red.attack.hand,
            elapsed: red.attack.elapsed,
            hitAt: red.attack.hitAt,
            hitChecked: red.attack.hitChecked,
          }
        : null,
      blueStaminaExhausted: blue.staminaExhausted,
      redStaminaExhausted: red.staminaExhausted,
      redGuardStamina: Math.round(red.guardStamina * 10) / 10,
    };
  };

  private hasBlockStamina(f: Fighter) {
    if (this.rules.staminaUnifiedEnabled) {
      return !f.staminaExhausted && f.guardStamina > epsilon;
    }
    return f.guardStamina + epsilon >= this.rules.guardMinimum;
  }
  private canRaiseGuard(f: Fighter) {
    if (this.rules.staminaUnifiedEnabled && f.staminaExhausted) return false;
    return (
      ['idle', 'walk'].includes(f.mode) &&
      f.guardRecoveryRemaining <= epsilon &&
      !f.guardNeedsRelease &&
      this.hasBlockStamina(f)
    );
  }
  private canAcceptBlock(f: Fighter) {
    if (this.rules.staminaUnifiedEnabled && f.staminaExhausted) return false;
    const lightHitCancel = this.isLightHitReaction(f);
    return (
      (['idle', 'walk'].includes(f.mode) || lightHitCancel) &&
      f.guardRecoveryRemaining <= epsilon &&
      !f.guardNeedsRelease &&
      this.hasBlockStamina(f)
    );
  }
  private isLightHitReaction(f: Fighter) {
    return (
      f.mode === 'hit' &&
      (this.rules.combatFeelEnabled ? f.lightHitReaction : f.clip === 'HitFrontFast')
    );
  }
  private raiseGuard(f: Fighter) {
    f.buffered = null;
    f.bufferedHand = null;
    f.counterpunchBuffered = false;
    f.guardState = 'raising';
    f.guardElapsed = 0;
    this.setAnimation(f, 'guard', 'BlockEnter', true);
  }
  private block(held: boolean, id: FighterId) {
    if (this.phase !== 'fighting' || !this.prerequisites()) return false;
    const f = this.fighters[id];
    if (held) {
      if (!this.canAcceptBlock(f) || f.guardHeld) return false;
      f.guardHeld = true;
      f.buffered = null;
      f.bufferedHand = null;
      f.counterpunchBuffered = false;
      if (this.canRaiseGuard(f)) this.raiseGuard(f);
    } else {
      f.guardNeedsRelease = false;
      if (!f.guardHeld) {
        this.publish();
        return true;
      }
      f.guardHeld = false;
      if (f.mode === 'guard') {
        f.guardState = 'lowering';
        f.guardElapsed = 0;
        this.setAnimation(f, 'guard-exit', 'BlockExit', true);
      }
    }
    if (!this.rules.staminaUnifiedEnabled) {
      f.guardRegenAt = this.clock + this.rules.guardRegenDelay;
    }
    this.publish();
    return true;
  }
  private canHop(f: Fighter) {
    return (
      ['idle', 'walk', 'guard-exit'].includes(f.mode) &&
      !f.guardHeld &&
      this.clock + epsilon >= f.hopReadyAt
    );
  }
  private jumpBack(id: FighterId) {
    if (this.phase !== 'fighting' || !this.prerequisites()) return false;
    const f = this.fighters[id];
    if (!this.canHop(f) || f.buffered) return false;
    const d = forward(facing(f, this.fighters[id === 'blue' ? 'red' : 'blue']));
    const direction = f.hop?.direction ?? { x: -d.x, z: -d.z };
    const travel = pathTravel(
      f,
      direction,
      f.hop?.travel ?? this.rules.hopTravel,
      this.rules.boundary,
      this.fighters[id === 'blue' ? 'red' : 'blue'],
      this.rules.separation
    );
    if (travel + epsilon < this.rules.hopMinimum) return false;
    if (f.mode === 'guard-exit') {
      f.buffered = 'jump-back';
      f.hop = { start: { x: f.x, z: f.z }, direction, travel };
    } else {
      f.hop = { start: { x: f.x, z: f.z }, direction, travel };
      if (!(id === 'red' && this.rules.cpuStateMachineEnabled)) {
        f.yaw = (Math.atan2(-direction.x, -direction.z) * 180) / Math.PI;
      }
      f.hopReadyAt = this.clock + this.rules.hopDuration + this.rules.hopRecovery;
      this.held[id] = { advance: false, strafeLeft: false, strafeRight: false };
      this.analog[id] = null;
      this.setAnimation(f, 'hop', 'JumpBack', true);
    }
    this.publish();
    return true;
  }

  private maxLinearSubstep() {
    return Math.max(1e-4, Math.min(this.rules.separation * 0.25, 0.005));
  }

  private stepLinearMovement(
    before: Record<FighterId, ArenaPoint>,
    velocity: Record<FighterId, { vx: number; vz: number }>,
    dt: number
  ): Record<FighterId, ArenaPoint> {
    if (dt <= 0) return before;
    const maxStep = Math.max(
      Math.hypot(velocity.blue.vx, velocity.blue.vz) * dt,
      Math.hypot(velocity.red.vx, velocity.red.vz) * dt
    );
    const substeps = Math.max(1, Math.ceil(maxStep / this.maxLinearSubstep()));
    const subDt = dt / substeps;
    let current = before;
    for (let i = 0; i < substeps; i++) {
      current = arenaLinearMovement(current, velocity, subDt, this.rules);
    }
    return current;
  }

  /**
   * Quest-only local directional dash along current movement intent.
   * Phone AR uses `dashStaminaCost` / `dashStaminaHook` and never reads `guardStamina`.
   * Unified stamina spends `dashStaminaCost` from `guardStamina` and shares exhaustion with block.
   */
  dash = (direction: AnalogMovement, roundId = this.roundId, id: FighterId = 'blue') => {
    if (
      !this.rules.dashEnabled ||
      roundId !== this.roundId ||
      this.phase !== 'fighting' ||
      !this.prerequisites()
    ) {
      return false;
    }
    const f = this.fighters[id];
    if (
      !['idle', 'walk'].includes(f.mode) ||
      f.guardHeld ||
      f.dash ||
      f.attack ||
      f.buffered ||
      this.clock + epsilon < f.dashReadyAt
    ) {
      return false;
    }
    if (this.rules.staminaUnifiedEnabled) {
      if (f.staminaExhausted || f.guardStamina <= epsilon) return false;
    } else if (
      this.rules.dashStaminaCost > 0 &&
      this.dashStaminaHook?.canAfford &&
      !this.dashStaminaHook.canAfford(id, this.rules.dashStaminaCost)
    ) {
      return false;
    }
    const advance = Number.isFinite(direction.advance) ? direction.advance : 0;
    const strafe = Number.isFinite(direction.strafe) ? direction.strafe : 0;
    const mag = Math.hypot(advance, strafe);
    if (mag <= epsilon) return false;
    const na = advance / mag;
    const ns = strafe / mag;
    const fwd = forward(f.yaw);
    const left = { x: fwd.z, z: -fwd.x };
    const ringDir = {
      x: fwd.x * na + left.x * ns,
      z: fwd.z * na + left.z * ns,
    };
    const simulated = this.stepLinearMovement(
      {
        blue: { x: this.fighters.blue.x, z: this.fighters.blue.z },
        red: { x: this.fighters.red.x, z: this.fighters.red.z },
      },
      id === 'blue'
        ? {
            blue: { vx: ringDir.x * this.rules.dashTravel, vz: ringDir.z * this.rules.dashTravel },
            red: { vx: 0, vz: 0 },
          }
        : {
            blue: { vx: 0, vz: 0 },
            red: { vx: ringDir.x * this.rules.dashTravel, vz: ringDir.z * this.rules.dashTravel },
          },
      1
    );
    if (distance(f, simulated[id]) + epsilon < this.rules.dashMinimum) return false;
    if (this.rules.staminaUnifiedEnabled) {
      f.guardStamina = Math.max(0, f.guardStamina - this.rules.dashStaminaCost);
      f.guardRegenAt = this.clock + this.rules.guardRegenDelay;
      if (f.guardStamina <= epsilon) f.staminaExhausted = true;
    } else if (this.rules.dashStaminaCost > 0) {
      this.dashStaminaHook?.spend?.(id, this.rules.dashStaminaCost);
    }
    const clip =
      Math.abs(ns) > Math.abs(na)
        ? ns > 0
          ? 'StrafeLeft'
          : 'StrafeRight'
        : na > 0
          ? 'WalkForward'
          : 'WalkBackward';
    f.dash = {
      direction: ringDir,
      travel: this.rules.dashTravel,
      moved: 0,
      elapsed: 0,
      clip,
    };
    f.dashReadyAt = this.clock + this.rules.dashDuration + this.rules.dashRecovery;
    this.setAnimation(f, 'walk', clip, true);
    this.publish();
    return true;
  };

  cancelDash = (id: FighterId = 'blue') => {
    const f = this.fighters[id];
    if (!f.dash) return false;
    f.dash = null;
    if (f.mode === 'walk') this.setAnimation(f, 'idle', 'IdleAggro');
    this.publish();
    return true;
  };

  setHeadEvasion = (
    input: HeadEvasionInput | null,
    roundId = this.roundId,
    id: FighterId = 'blue'
  ) => {
    if (roundId !== this.roundId) return;
    const f = this.fighters[id];
    if (
      !this.rules.headEvasionEnabled ||
      input === null ||
      this.phase !== 'fighting' ||
      !this.prerequisites()
    ) {
      const wasActive = f.evadeUntil > 0;
      f.evadingPose = false;
      f.evadeOutOfBounds = false;
      f.evadeUntil = 0;
      f.evadeArmed = false;
      if (wasActive) {
        f.evadeCooldownUntil = Math.max(
          f.evadeCooldownUntil,
          this.clock + this.rules.evadeCooldown
        );
      }
      return;
    }
    const outOfBounds = input.outOfBounds === true;
    const wantPose = !outOfBounds && (Boolean(input.duck) || Boolean(input.weave));
    f.evadingPose = wantPose;
    f.evadeOutOfBounds = outOfBounds;
    if (outOfBounds) {
      if (f.evadeUntil > 0) {
        f.evadeUntil = 0;
        f.evadeCooldownUntil = Math.max(
          f.evadeCooldownUntil,
          this.clock + this.rules.evadeCooldown
        );
      }
      f.evadeArmed = false;
      return;
    }
    if (!wantPose) {
      if (f.evadeUntil > 0) {
        f.evadeUntil = 0;
        f.evadeCooldownUntil = Math.max(
          f.evadeCooldownUntil,
          this.clock + this.rules.evadeCooldown
        );
      }
      if (this.clock + epsilon >= f.evadeCooldownUntil) {
        f.evadeArmed = true;
      }
      return;
    }
    const canEvadeMode =
      !['hit', 'launch', 'landing', 'hop', 'settling', 'guard', 'guard-break'].includes(f.mode) &&
      !f.guardHeld &&
      f.guardState === 'off';
    if (f.evadeArmed && canEvadeMode && this.clock + epsilon >= f.evadeCooldownUntil) {
      f.evadeArmed = false;
      f.evadeUntil = this.clock + this.rules.evadeDuration;
    }
  };

  previewClip = (fighter: FighterId, clip: string) => {
    if (this.phase !== 'setup' || !this.prerequisites() || !ARENA_CLIPS.includes(clip))
      return false;
    this.stopPreview();
    this.preview = { fighter, clip, elapsed: 0 };
    this.setAnimation(this.fighters[fighter], 'idle', clip, true);
    this.publish();
    return true;
  };

  stopPreview = () => {
    if (!this.preview) return;
    this.setAnimation(this.fighters[this.preview.fighter], 'idle', 'IdleAggro', true);
    this.preview = null;
    this.publish();
  };

  getTransform = (id: FighterId): FighterTransform => {
    const fighter = this.fighters[id];
    return { x: fighter.x, z: fighter.z, lift: fighter.lift, yaw: fighter.yaw };
  };

  recordFrame = (
    token: number,
    dt: number,
    active = this.phase === 'fighting' || this.phase === 'ending' || !!this.preview
  ) => {
    if (!this.isCurrent(token) || !this.prerequisites() || !Number.isFinite(dt) || dt <= 0) return;
    if (!active) return;
    this.frameTotal += dt;
    this.frameSamples++;
    if (this.frameSamples % 60 === 0) {
      this.fps = Math.round(this.frameSamples / this.frameTotal);
      this.publish();
    }
  };

  tick = (token: number, dt: number, simulate = true): number => {
    if (!this.isCurrent(token) || !Number.isFinite(dt) || dt <= 0 || dt > 0.1) return 0;
    if (this.tracking && this.landscape)
      this.stableTime = Math.min(this.rules.stableTracking, this.stableTime + dt);
    if (!this.prerequisites() || !simulate) {
      this.publish();
      return 0;
    }
    if (this.preview) {
      this.preview.elapsed += dt;
      const clip = manifest.clips.find((entry) => entry.name === this.preview?.clip)!;
      if (!clip.loopRecommended && this.preview.elapsed + epsilon >= clip.durationSeconds)
        this.stopPreview();
    }
    // Tracking/readiness and networking keep running; only fighter time stops.
    const pause = Math.min(dt, this.impactPauseRemaining);
    this.impactPauseRemaining = Math.max(0, this.impactPauseRemaining - pause);
    dt -= pause;
    if (dt < epsilon) {
      this.publish();
      return 0;
    }
    if (this.finisherRemaining > 0 && this.phase === 'fighting') {
      this.finisherRemaining = Math.max(0, this.finisherRemaining - dt);
      if (this.finisherRemaining <= epsilon) {
        this.finisherRemaining = 0;
        this.rules = { ...this.rules, cpuEnabled: this.finisherCpuEnabled };
        this.fighters.red.health = 0;
        this.endRound([]);
        this.publish();
        return dt;
      }
      const player = this.fighters.blue;
      player.punchProgress = this.rules.punchStringLength;
      player.uppercutWindowUntil = this.clock + this.finisherRemaining + dt;
      const elapsed = 5 - this.finisherRemaining;
      const fadeIn = Math.min(1, elapsed / 0.5);
      this.fighters.red.yaw = this.finisherDazeYaw + 8 * fadeIn * Math.sin(elapsed * 2.5);
    }
    if (this.phase === 'ending') {
      this.tickEnding(dt);
      this.publish();
      return dt;
    }
    if (this.phase !== 'fighting') {
      this.publish();
      return dt;
    }
    this.clock += dt;
    const posesBefore = Object.fromEntries(ids.map((id) => [id, this.contactPose(id)])) as Record<
      FighterId,
      ContactPose
    >;
    for (const id of ids) {
      const fighter = this.fighters[id];
      fighter.elapsed += dt;
      if (fighter.evadeUntil > 0 && this.clock + epsilon >= fighter.evadeUntil) {
        fighter.evadeUntil = 0;
        fighter.evadeCooldownUntil = Math.max(
          fighter.evadeCooldownUntil,
          this.clock + this.rules.evadeCooldown
        );
      }
      if (
        !fighter.evadingPose &&
        !fighter.evadeOutOfBounds &&
        !fighter.evadeArmed &&
        fighter.evadeUntil === 0 &&
        this.clock + epsilon >= fighter.evadeCooldownUntil
      ) {
        fighter.evadeArmed = true;
      }
      if (fighter.uppercutWindowUntil > 0 && this.clock + epsilon >= fighter.uppercutWindowUntil)
        this.clearReward(fighter);
      if (
        this.rules.combatFeelEnabled &&
        !['hit', 'launch', 'landing', 'guard-break', 'defeat', 'defeated'].includes(fighter.mode) &&
        this.clock >= fighter.poiseRecoveryAt &&
        fighter.poise < this.rules.poiseMax
      ) {
        fighter.poise = Math.min(
          this.rules.poiseMax,
          fighter.poise + this.rules.poiseRecoveryPerSec * dt
        );
      }
      if (fighter.mode === 'hit' && this.clock + epsilon >= fighter.staggerUntil) {
        this.setAnimation(fighter, 'idle', 'IdleAggro');
        if (id === 'red') this.recoverRedAfterHit();
      }
      if (fighter.guardHeld && this.canRaiseGuard(fighter)) this.raiseGuard(fighter);
      if (fighter.counterpunchBuffered) {
        if (fighter.guardHeld || this.clock > fighter.counterpunchUntil + epsilon) {
          this.dropBuffered(id, fighter.guardHeld ? 'guard-held' : 'expired');
        } else if (
          this.clock + epsilon >= fighter.punchReadyAt &&
          ['idle', 'walk'].includes(fighter.mode)
        ) {
          const nextHand = fighter.bufferedHand ?? undefined;
          const nextOutcomeId = this.bufferedOutcomeId[id] ?? undefined;
          fighter.buffered = null;
          fighter.bufferedHand = null;
          fighter.counterpunchBuffered = false;
          this.bufferedOutcomeId[id] = null;
          this.startAttack(id, 'punch', nextHand, nextOutcomeId);
        }
      }
    }
    this.observeCPUOpponent();
    this.defendCPU();
    for (const id of ids) this.advanceDefense(id, dt);
    this.move(dt);
    this.decideCPU();

    // Capture all eligible hits before applying any stagger/KO: simultaneous attacks are fair.
    const hits: {
      attacker: FighterId;
      defender: FighterId;
      kind: AttackKind;
      hand: 'L' | 'R';
      recovery: number;
      blocked: boolean;
      point: { x: number; y: number; z: number };
      outcomeId?: number;
    }[] = [];
    for (const id of ids) {
      const fighter = this.fighters[id];
      const attack = fighter.attack;
      if (!attack) continue;
      // An action begun at this step's end receives time on the next step.
      if (posesBefore[id].clip === fighter.clip) attack.elapsed += dt;
    }
    this.stepUppercuts();
    // Finish both fighters' steps before testing contact, independent of update order.
    for (const id of ids) {
      const attack = this.fighters[id].attack;
      if (!attack) continue;
      const activeEnd =
        attack.kind === 'punch' ? this.rules.punchActiveEnd : this.rules.uppercutActiveEnd;
      const immediate = this.rules.questImmediateBlueContact && id === 'blue';
      const allowInitialImmediate = immediate && !attack.immediateSwept;
      const allowUppercutImmediate = immediate && attack.kind === 'uppercut';
      const useFullImmediatePose = allowInitialImmediate || allowUppercutImmediate;
      const allowStockWindow = useFullImmediatePose || attack.elapsed + epsilon >= attack.hitAt;
      const allowLiveGlove =
        id === 'blue' &&
        this.rules.questLiveGloveContact === true &&
        attack.elapsed + epsilon <= Math.min(activeEnd, 0.22);
      if (!attack.hitChecked && (allowStockWindow || allowLiveGlove)) {
        const defender = id === 'blue' ? 'red' : 'blue';
        const defenderCanBeHit = canFighterBeHit(this.fighters[defender].mode);
        const contactTolerance =
          this.rules.contactTolerance +
          (attack.kind === 'uppercut' ? this.uppercutContactPadding : 0);
        const defenderPose = this.contactPose(defender);
        let point: { x: number; y: number; z: number } | null = null;
        if (defenderCanBeHit && allowStockWindow) {
          const after = this.contactPose(id);
          const before =
            posesBefore[id].clip === after.clip
              ? posesBefore[id]
              : { ...after, elapsed: Math.max(0, attack.elapsed - dt) };
          const sweepClip = this.collisionClipForAttack(attack);
          // On immediate tick 1 (and throughout an uppercut lunge), sweep the authored
          // extension at current fighter positions; later punch ticks never extend static misses.
          const sweepAfter = useFullImmediatePose
            ? { ...after, clip: sweepClip, elapsed: activeEnd, yaw: attack.yaw }
            : { ...after, clip: sweepClip };
          const sweepBefore = useFullImmediatePose
            ? { ...sweepAfter, elapsed: attack.hitAt }
            : { ...before, clip: sweepClip };
          point = sweptContact(
            sweepBefore,
            sweepAfter,
            useFullImmediatePose ? defenderPose : posesBefore[defender],
            defenderPose,
            useFullImmediatePose ? attack.hitAt : Math.max(attack.hitAt, attack.elapsed - dt),
            useFullImmediatePose ? activeEnd : Math.min(activeEnd, attack.elapsed),
            attack.hand,
            contactTolerance
          );
          if (allowInitialImmediate) attack.immediateSwept = true;
        }
        if (!point && defenderCanBeHit && allowLiveGlove) {
          point = this.checkBlueLiveGloveContact(
            attack,
            posesBefore[defender],
            defenderPose,
            contactTolerance
          );
        }
        if (point) {
          attack.hitChecked = true;
          if (id === 'blue') {
            this.blueGloveFloorNs[attack.hand] = Math.max(
              this.blueGloveFloorNs[attack.hand],
              this.latestBlueGloveNs(attack.hand)
            );
          }
          if (attack.kind === 'punch' && this.isEvading(defender)) {
            this.fighters[defender].evadeHits.push({
              id: ++this.evadeSequence,
              attacker: id,
              kind: attack.kind,
              hand: attack.hand,
            });
            this.resolveOutcome(attack.outcomeId, 'evaded');
            if (this.rules.combatFeelEnabled) {
              this.fighters[defender].dodgeCounterUntil =
                this.clock + this.rules.dodgeCounterWindow;
            }
          } else {
            hits.push({
              attacker: id,
              defender,
              kind: attack.kind,
              hand: attack.hand,
              outcomeId: attack.outcomeId,
              point,
              recovery: Math.max(0, attack.duration - attack.elapsed),
              blocked:
                attack.kind === 'punch' &&
                this.cpuGuardCoversPunch(defender) &&
                inCone(
                  this.fighters[defender],
                  this.fighters[id],
                  this.effectiveCombatYaw(defender),
                  this.rules.guardCone
                ),
            });
          }
        } else {
          const movingLiveGlove = allowLiveGlove && this.hasBlueLiveGloveMotion(attack);
          const uppercutRetry =
            attack.kind === 'uppercut' && attack.elapsed + epsilon < this.rules.uppercutStepEnd;
          const canRetry = !immediate
            ? attack.elapsed + epsilon < activeEnd
            : uppercutRetry || (attack.kind === 'punch' && movingLiveGlove);
          if (!canRetry || attack.elapsed + epsilon >= activeEnd) {
            const whiffed = !attack.hitChecked;
            this.finalizeAttackMiss(id, attack);
            if (whiffed && id === 'blue') this.noteCpuWhiff();
          }
        }
      }
    }
    for (const hit of hits) {
      const fighter = this.fighters[hit.defender];
      const attackerFighter = this.fighters[hit.attacker];
      if (hit.blocked) {
        fighter.guardStamina = Math.max(0, fighter.guardStamina - this.rules.guardPunchCost);
        fighter.guardRegenAt = this.clock + this.rules.guardRegenDelay;
        const broken = fighter.guardStamina <= epsilon;
        if (broken) {
          if (this.rules.staminaUnifiedEnabled) fighter.staminaExhausted = true;
          this.exhaustGuard(fighter);
          if (hit.defender === 'red') {
            this.cpuTelegraph = null;
            this.cpuLockedAttackYaw = null;
            this.cpuShellActive = false;
            this.cpuCounterQueued = false;
            this.cpuComboQueued = false;
            this.cpuComboWindup = false;
            this.cpuAiState = 'stagger';
            this.cpuStateUntil = this.clock + fighter.guardRecoveryRemaining;
          }
        } else {
          this.setAnimation(fighter, 'guard', 'BlockHit', true);
          if (hit.defender === 'red') this.noteCpuBlockedPunch();
        }
        if (hit.attacker === 'red') this.noteCpuComboChain();
        fighter.impact = {
          id: ++this.impactSequence,
          kind: hit.kind,
          hand: hit.hand,
          ...hit.point,
          outcome: broken ? 'guard-break' : 'blocked',
          staggerDuration: broken ? fighter.guardRecoveryRemaining : 0,
          clip: fighter.clip,
        };
        this.resolveOutcome(hit.outcomeId, broken ? 'guard-break' : 'blocked');
        this.impactPauseRemaining = Math.max(this.impactPauseRemaining, this.rules.blockHitstop);
        continue;
      }

      if (!this.rules.combatFeelEnabled) {
        this.applyCombatDamage(
          fighter,
          hit.kind === 'punch' ? this.rules.punchDamage : this.rules.uppercutDamage
        );
        if (fighter.attack) this.finalizeAttackMiss(hit.defender, fighter.attack);
        fighter.attack = null;
        this.dropBuffered(hit.defender, 'interrupted');
        this.clearReward(fighter);
        fighter.impact = {
          id: ++this.impactSequence,
          kind: hit.kind,
          hand: hit.hand,
          ...hit.point,
          outcome: 'hit',
        };
        this.resolveOutcome(hit.outcomeId, 'hit');
        if (hit.attacker === 'red') this.noteCpuComboChain();
        if (hit.kind === 'uppercut') fighter.guardHeld = false;
        fighter.guardState = 'off';
        fighter.guardElapsed = 0;
        if (!this.rules.staminaUnifiedEnabled) {
          fighter.guardRegenAt = this.clock + this.rules.guardRegenDelay;
        }
        this.impactPauseRemaining = Math.max(
          this.impactPauseRemaining,
          hit.kind === 'uppercut' ? this.rules.uppercutHitstop : this.rules.punchHitstop
        );
        fighter.staggerUntil = this.clock + this.rules.punchDefenseLock;
        fighter.punchReadyAt = this.clock + this.rules.counterpunchRecovery;
        fighter.motionInitialLift = fighter.lift;
        const settling =
          hit.kind === 'punch' &&
          (fighter.mode === 'hop' || fighter.mode === 'settling') &&
          fighter.lift > epsilon;
        fighter.hop = null;
        fighter.dash = null;
        if (settling) {
          fighter.mode = 'settling';
          fighter.elapsed = 0;
          fighter.staggerUntil += this.rules.settleDuration;
          fighter.punchReadyAt += this.rules.settleDuration;
        } else
          this.setAnimation(
            fighter,
            hit.kind === 'uppercut' ? 'launch' : 'hit',
            hit.kind === 'uppercut' ? 'HitFront' : 'HitFrontFast',
            true
          );
        this.held[hit.defender] = { advance: false, strafeLeft: false, strafeRight: false };
        this.analog[hit.defender] = null;
        if (hit.defender === 'red') this.cpuAttackAt = null;
        continue;
      }

      // Quest combat feel path: directional hit reactions, poise meter & anti-stunlock.
      const counterActive = this.clock + epsilon < attackerFighter.dodgeCounterUntil;
      if (counterActive) attackerFighter.dodgeCounterUntil = 0;
      const baseDamage = hit.kind === 'punch' ? this.rules.punchDamage : this.rules.uppercutDamage;
      const appliedDamage = counterActive
        ? Math.round(baseDamage * this.rules.dodgeCounterDamageMultiplier)
        : baseDamage;
      this.applyCombatDamage(fighter, appliedDamage);
      const poiseHit =
        hit.kind === 'uppercut' ? this.rules.poiseUppercutDamage : this.rules.poisePunchDamage;
      fighter.poise = Math.max(0, fighter.poise - poiseHit);
      fighter.poiseRecoveryAt = this.clock + this.rules.poiseRecoveryDelay;

      const hyperArmored =
        hit.kind !== 'uppercut' &&
        fighter.health > 0 &&
        this.clock + epsilon < fighter.hyperArmorUntil;
      const defenderForward = forward(
        hit.defender === 'red' ? fighter.yaw : this.effectiveCombatYaw(hit.defender)
      );
      const hitDx = fighter.x - attackerFighter.x;
      const hitDz = fighter.z - attackerFighter.z;
      const hitDist = Math.hypot(hitDx, hitDz) || 1;
      const hitDir = { x: hitDx / hitDist, z: hitDz / hitDist };
      const rearHit = defenderForward.x * hitDir.x + defenderForward.z * hitDir.z > 0.35;

      const poiseBroken = fighter.poise <= epsilon;
      if (poiseBroken) fighter.poise = this.rules.poiseMax;

      if (this.clock > fighter.stunWindowResetAt) {
        fighter.stunChainCount = 0;
      }
      fighter.stunWindowResetAt = this.clock + this.rules.antiStunlockWindow;

      if (hyperArmored) {
        if (hit.defender === 'red' && this.rules.cpuArmorCounter === true)
          this.cpuCounterQueued = true;
        fighter.impact = {
          id: ++this.impactSequence,
          kind: hit.kind,
          hand: hit.hand,
          ...hit.point,
          outcome: 'hit',
          heavy: hit.kind === 'uppercut',
          counter: counterActive,
          damage: appliedDamage,
          staggerDuration: 0,
          clip: fighter.clip,
        };
        this.resolveOutcome(hit.outcomeId, 'hit');
        this.impactPauseRemaining = Math.max(
          this.impactPauseRemaining,
          this.rules.punchHitstop * 0.7
        );
        continue;
      }

      fighter.stunChainCount += 1;
      const hitLimitReached = fighter.stunChainCount >= this.cpuStunChainLimit(hit.defender);
      const heavyStagger = hit.kind === 'uppercut' || poiseBroken;
      const mediumHit =
        !heavyStagger && (counterActive || rearHit || attackerFighter.punchProgress >= 1);
      const stunDuration = heavyStagger
        ? this.rules.heavyStaggerDuration
        : mediumHit
          ? this.rules.mediumHitLock
          : this.rules.lightHitLock;

      if (hitLimitReached || poiseBroken) {
        fighter.stunChainCount = 0;
        fighter.hyperArmorUntil = this.clock + stunDuration + this.rules.antiStunlockHyperArmor;
      }

      const directionalClip = heavyStagger
        ? 'HitFront'
        : rearHit
          ? 'HitBack'
          : mediumHit
            ? hit.hand === 'L'
              ? 'HitRight'
              : 'HitLeft'
            : hit.hand === 'L'
              ? 'HitFrontFast'
              : 'HitLeft';

      if (fighter.attack) this.finalizeAttackMiss(hit.defender, fighter.attack);
      fighter.attack = null;
      this.dropBuffered(hit.defender, 'interrupted');
      this.clearReward(fighter);
      fighter.impact = {
        id: ++this.impactSequence,
        kind: hit.kind,
        hand: hit.hand,
        ...hit.point,
        outcome: 'hit',
        heavy: heavyStagger,
        counter: counterActive,
        damage: appliedDamage,
        staggerDuration: stunDuration,
        clip: directionalClip,
      };
      this.resolveOutcome(hit.outcomeId, 'hit');
      if (hit.attacker === 'red') this.noteCpuComboChain();
      fighter.lightHitReaction = !heavyStagger && !mediumHit;
      if (hit.kind === 'uppercut') fighter.guardHeld = false;
      fighter.guardState = 'off';
      fighter.guardElapsed = 0;
      if (!this.rules.staminaUnifiedEnabled) {
        fighter.guardRegenAt = this.clock + this.rules.guardRegenDelay;
      }
      this.impactPauseRemaining = Math.max(
        this.impactPauseRemaining,
        heavyStagger ? this.rules.uppercutHitstop : this.rules.punchHitstop
      );
      fighter.staggerUntil = this.clock + stunDuration;
      fighter.punchReadyAt =
        this.clock + Math.max(this.rules.counterpunchRecovery, stunDuration * 0.85);
      fighter.motionInitialLift = fighter.lift;
      const settling =
        hit.kind === 'punch' &&
        (fighter.mode === 'hop' || fighter.mode === 'settling') &&
        fighter.lift > epsilon;
      fighter.hop = null;
      fighter.dash = null;
      if (settling) {
        fighter.mode = 'settling';
        fighter.elapsed = 0;
        fighter.staggerUntil += this.rules.settleDuration;
        fighter.punchReadyAt += this.rules.settleDuration;
      } else {
        this.setAnimation(
          fighter,
          hit.kind === 'uppercut' ? 'launch' : 'hit',
          directionalClip,
          true
        );
      }
      this.held[hit.defender] = { advance: false, strafeLeft: false, strafeRight: false };
      this.analog[hit.defender] = null;
      if (hit.defender === 'red') {
        this.cpuAttackAt = null;
        this.cpuTelegraph = null;
        this.cpuLockedAttackYaw = null;
        this.cpuComboQueued = false;
        this.cpuComboWindup = false;
        this.cpuShellActive = false;
        if (this.rules.cpuArmorCounter === true && hitLimitReached) this.cpuCounterQueued = true;
        else this.cpuCounterQueued = false;
        this.cpuAiState = heavyStagger ? 'stagger' : 'hit-react';
        this.cpuStateUntil = fighter.staggerUntil;
        if (hit.kind === 'punch') {
          this.redRecoil = {
            direction: hitDir,
            travel: this.rules.reactionRecoilTravel * (heavyStagger ? 1 : mediumHit ? 0.4 : 0.2),
            elapsed: 0,
          };
        }
      }
    }
    // A Quest Blue contact lets reactions animate immediately, including on trades.
    if (this.rules.questImmediateBlueContact && hits.some((hit) => hit.attacker === 'blue'))
      this.impactPauseRemaining = 0;
    // Grant openings after all hits resolve, so a simultaneous counter cannot create a stale cue.
    for (const hit of hits) {
      const attacker = this.fighters[hit.attacker];
      const defender = this.fighters[hit.defender];
      if (
        hit.kind !== 'punch' ||
        hit.blocked ||
        !canFighterAttack(attacker.mode) ||
        attacker.health === 0 ||
        defender.health === 0
      )
        continue;
      if (attacker.punchProgress >= this.rules.punchStringLength) continue;
      attacker.punchProgress++;
      if (attacker.punchProgress === this.rules.punchStringLength) {
        attacker.rewardAt = this.clock;
        attacker.uppercutWindowUntil = this.clock + hit.recovery + this.rules.uppercutWindow;
        attacker.punchRestUntil = this.clock + hit.recovery + this.rules.punchRest;
        if (attacker.buffered === 'punch') {
          this.dropBuffered(hit.attacker, 'rest');
        }
      }
    }
    if (ids.some((id) => this.fighters[id].health === 0)) {
      this.endRound(hits);
    } else {
      for (const id of ids) {
        const fighter = this.fighters[id];
        const chainAt = this.rules.questPunchComboChainAt;
        const canChainBuffered =
          id === 'blue' &&
          chainAt !== undefined &&
          fighter.attack !== null &&
          fighter.attack.kind === 'punch' &&
          (fighter.buffered === 'punch' || fighter.buffered === 'uppercut') &&
          fighter.attack.elapsed + epsilon >= chainAt &&
          (fighter.attack.hitChecked ||
            fighter.attack.elapsed + epsilon >= Math.min(this.rules.punchActiveEnd, chainAt));
        if (
          fighter.attack &&
          (fighter.attack.elapsed + epsilon >= fighter.attack.duration || canChainBuffered)
        ) {
          this.finalizeAttackMiss(id, fighter.attack);
          const next = fighter.buffered;
          const nextHand = fighter.bufferedHand ?? undefined;
          const nextOutcomeId = this.bufferedOutcomeId[id] ?? undefined;
          fighter.attack = null;
          fighter.buffered = null;
          fighter.bufferedHand = null;
          this.bufferedOutcomeId[id] = null;
          this.setAnimation(fighter, 'idle', 'IdleAggro');
          if (id === 'red') this.recoverCPU();
          // A buffered Uppercut already consumed its earned opportunity.
          if (next === 'jump-back') this.jumpBack(id);
          else if (next) this.startAttack(id, next, nextHand, nextOutcomeId);
        } else if (fighter.mode === 'launch') {
          this.advanceLaunch(fighter, false);
        } else if (
          fighter.mode === 'landing' &&
          fighter.elapsed + epsilon >= clipDuration('HitFront')
        ) {
          this.setAnimation(fighter, 'idle', 'IdleAggro');
          if (id === 'red') this.recoverRedAfterHit();
        }
      }
    }
    this.publish();
    return dt;
  };

  private newFighter(x: number): Fighter {
    return {
      health: this.rules.health,
      x,
      z: 0,
      yaw: x < 0 ? 90 : -90,
      lift: 0,
      mode: 'idle',
      clip: 'IdleAggro',
      animationId: ++this.animationSequence,
      elapsed: 0,
      punchProgress: 0,
      uppercutIndex: 0,
      attack: null,
      buffered: null,
      staggerUntil: 0,
      punchReadyAt: 0,
      punchRestUntil: 0,
      counterpunchBuffered: false,
      counterpunchUntil: 0,
      uppercutWindowUntil: 0,
      rewardAt: 0,
      impact: null,
      poise: this.rules.poiseMax,
      poiseRecoveryAt: 0,
      hyperArmorUntil: 0,
      stunChainCount: 0,
      stunWindowResetAt: 0,
      dodgeCounterUntil: 0,
      lightHitReaction: false,
      guardStamina: this.rules.guardCapacity,
      staminaExhausted: false,
      guardState: 'off',
      guardHeld: false,
      guardNeedsRelease: false,
      guardElapsed: 0,
      guardRecoveryRemaining: 0,
      guardRegenAt: 0,
      hopReadyAt: 0,
      hop: null,
      dashReadyAt: 0,
      dash: null,
      evadingPose: false,
      evadeOutOfBounds: false,
      evadeArmed: true,
      evadeUntil: 0,
      evadeCooldownUntil: 0,
      bufferedHand: null,
      evadeHits: [],
      motionInitialLift: 0,
    };
  }

  private isCurrent(token: number) {
    return this.attached && token === this.token;
  }
  private prerequisites() {
    return (
      this.attached &&
      this.landscape &&
      (this.virtualReady ||
        (this.tracking && this.stableTime + epsilon >= this.rules.stableTracking && this.placed)) &&
      this.assets.size === 3 &&
      !this.error
    );
  }
  private setAnimation(fighter: Fighter, mode: FighterMode, clip: string, restart = false) {
    if (restart || fighter.mode !== mode || fighter.clip !== clip) {
      fighter.mode = mode;
      fighter.clip = clip;
      fighter.animationId = ++this.animationSequence;
      fighter.elapsed = 0;
    }
  }
  private collisionClipForAttack(attack: Attack): string {
    const stock = `Combo_${attack.kind === 'punch' ? 'Punch' : 'Uppercut'}${attack.hand}`;
    if (this.questAttackClipSuffix !== '_Q') return stock;
    if (attack.kind === 'punch') return stock;
    const visual = `${stock}_Q`;
    return collisionClipAvailable(visual) ? visual : stock;
  }
  private contactPose(id: FighterId): ContactPose {
    const f = this.fighters[id];
    return {
      x: f.x,
      z: f.z,
      lift: f.lift,
      yaw:
        (this.rules.combatFeelEnabled ? f.attack?.yaw : undefined) ?? this.effectiveCombatYaw(id),
      clip: f.clip,
      elapsed: f.attack?.elapsed ?? f.elapsed,
    };
  }
  clearHeldMovement = () => {
    this.held = {
      blue: { advance: false, strafeLeft: false, strafeRight: false },
      red: { advance: false, strafeLeft: false, strafeRight: false },
    };
    this.analog = { blue: null, red: null };
    for (const f of Object.values(this.fighters)) f.guardHeld = false;
  };
  private clearInput() {
    this.clearHeldMovement();
    this.redRecoil = null;
    this.clearQuestGlovePoses();
    ids.forEach((id) => {
      this.dropBuffered(id, 'interrupted');
      this.fighters[id].dash = null;
      this.fighters[id].evadingPose = false;
      this.fighters[id].evadeOutOfBounds = false;
      this.fighters[id].evadeUntil = 0;
      this.fighters[id].evadeArmed = false;
      if (this.fighters[id].mode !== 'hop') this.fighters[id].hop = null;
    });
  }
  private pause() {
    this.stopPreview();
    this.clearInput();
    if (this.phase === 'fighting' || this.phase === 'ending') {
      this.resumePhase = this.phase;
      this.phase = 'paused';
    }
    for (const id of ids) {
      const fighter = this.fighters[id];
      if (fighter.attack) this.finalizeAttackMiss(id, fighter.attack);
      fighter.attack = null;
      fighter.staggerUntil = 0;
      fighter.punchReadyAt = 0;
      this.clearReward(fighter);
      fighter.impact = null;
      fighter.evadeHits = [];
      fighter.dodgeCounterUntil = 0;
      fighter.guardHeld = false;
      fighter.guardNeedsRelease = false;
      fighter.evadeCooldownUntil = 0;
      if (fighter.guardState !== 'exhausted') fighter.guardState = 'off';
      if (['attack', 'hit', 'walk', 'guard', 'guard-exit'].includes(fighter.mode))
        this.setAnimation(fighter, 'idle', 'IdleAggro');
    }
    this.cpuAttackAt = null;
    this.cpuObservedAttack = null;
    this.cpuReactAt = 0;
    this.cpuGuardUntil = 0;
    this.cpuDefenseDone = false;
    this.cpuTelegraph = null;
    this.cpuLockedAttackYaw = null;
    this.guardMoveSeconds = { blue: 0, red: 0 };
    this.redLocoCandidate = null;
    this.redLocoCandidateSeconds = 0;
    this.cpuAiState = 'approach';
    this.cpuStateUntil = this.rules.cpuStateMachineEnabled
      ? this.clock + this.rules.cpuFirstDelay
      : 0;
    this.impactPauseRemaining = 0;
  }
  private clearReward(fighter: Fighter) {
    fighter.punchProgress = 0;
    fighter.uppercutWindowUntil = 0;
  }
  private uppercutReady(fighter: Fighter) {
    return (
      this.phase === 'fighting' &&
      fighter.punchProgress === this.rules.punchStringLength &&
      this.clock + epsilon < fighter.uppercutWindowUntil
    );
  }
  private requestAttack(id: FighterId, kind: AttackKind, preferredHand?: 'L' | 'R') {
    const safeHand = preferredHand === 'L' || preferredHand === 'R' ? preferredHand : undefined;
    const fighter = this.fighters[id];
    if (
      this.phase !== 'fighting' ||
      !this.prerequisites() ||
      !this.canAcceptAttack(fighter, kind)
    ) {
      this.recordDroppedAttack(id, kind, safeHand);
      return false;
    }
    if (kind === 'punch' && this.clock + epsilon < fighter.punchReadyAt) {
      const entry = this.recordAttackOutcome({
        fighter: id,
        kind,
        hand: safeHand ?? null,
        roundId: this.roundId,
        timeSeconds: this.clock,
        distanceAtRequest: distance(this.fighters.blue, this.fighters.red),
        queueStatus: 'buffered',
        resolution: 'pending',
      });
      fighter.buffered = 'punch';
      fighter.bufferedHand = safeHand ?? null;
      fighter.counterpunchBuffered = true;
      fighter.counterpunchUntil = fighter.punchReadyAt + this.rules.counterpunchBuffer;
      this.bufferedOutcomeId[id] = entry.id;
      this.publish();
      return true;
    }
    const chainAt = this.rules.questPunchComboChainAt;
    const canChainNow =
      id === 'blue' &&
      chainAt !== undefined &&
      fighter.attack !== null &&
      fighter.attack.kind === 'punch' &&
      !fighter.buffered &&
      fighter.attack.elapsed + epsilon >= chainAt &&
      (fighter.attack.hitChecked ||
        fighter.attack.elapsed + epsilon >= Math.min(this.rules.punchActiveEnd, chainAt));
    if (canChainNow && fighter.attack) {
      this.finalizeAttackMiss(id, fighter.attack);
      fighter.attack = null;
      this.setAnimation(fighter, 'idle', 'IdleAggro');
    } else if (fighter.attack || fighter.mode === 'guard-exit') {
      if (fighter.buffered && !(kind === 'uppercut' && fighter.buffered === 'punch')) {
        this.recordDroppedAttack(id, kind, safeHand, 'buffer-full');
        return false;
      }
      if (kind === 'uppercut' && fighter.buffered === 'punch') {
        this.dropBuffered(id, 'interrupted');
      }
      const entry = this.recordAttackOutcome({
        fighter: id,
        kind,
        hand: safeHand ?? null,
        roundId: this.roundId,
        timeSeconds: this.clock,
        distanceAtRequest: distance(this.fighters.blue, this.fighters.red),
        queueStatus: 'buffered',
        resolution: 'pending',
      });
      fighter.buffered = kind;
      fighter.bufferedHand = safeHand ?? null;
      this.bufferedOutcomeId[id] = entry.id;
      if (kind === 'uppercut') this.clearReward(fighter);
      this.publish();
      return true;
    }
    if (kind === 'uppercut') this.clearReward(fighter);
    const entry = this.recordAttackOutcome({
      fighter: id,
      kind,
      hand: safeHand ?? null,
      roundId: this.roundId,
      timeSeconds: this.clock,
      distanceAtRequest: distance(this.fighters.blue, this.fighters.red),
      queueStatus: 'applied',
      resolution: 'pending',
    });
    this.startAttack(id, kind, safeHand, entry.id);
    this.publish();
    return true;
  }
  private classifyDropReason(fighter: Fighter, kind: AttackKind): ArenaAttackDropReason {
    if (this.phase !== 'fighting' || !this.prerequisites()) return 'inactive';
    if (kind === 'uppercut' && !this.uppercutReady(fighter)) return 'uppercut-locked';
    if (fighter.guardHeld) return 'guard-held';
    const lightHitCancel = this.isLightHitReaction(fighter);
    const bufferingCounter =
      kind === 'punch' &&
      lightHitCancel &&
      this.clock + epsilon >= fighter.punchReadyAt - this.rules.counterpunchBuffer;
    if (!canFighterAttack(fighter.mode) && !bufferingCounter) return 'staggered';
    if (kind === 'punch') {
      if (this.clock + epsilon < fighter.punchRestUntil) return 'rest';
      if (this.clock + epsilon < fighter.punchReadyAt - this.rules.counterpunchBuffer) {
        return 'recovery';
      }
    }
    return 'buffer-full';
  }
  private recordAttackOutcome(entry: Omit<ArenaAttackOutcome, 'id'>): ArenaAttackOutcome {
    const item: ArenaAttackOutcome = { id: ++this.attackOutcomeSequence, ...entry };
    this.attackOutcomes.push(item);
    if (this.attackOutcomes.length > 32) this.attackOutcomes.shift();
    return item;
  }
  private resolveOutcome(
    outcomeId: number | null | undefined,
    resolution: ArenaAttackResolution,
    dropReason?: ArenaAttackDropReason
  ) {
    if (typeof outcomeId !== 'number') return;
    const item = this.attackOutcomes.find((entry) => entry.id === outcomeId);
    if (!item || item.resolution !== 'pending') return;
    item.resolution = resolution;
    item.resolutionTimeSeconds = this.clock;
    item.distanceAtResolution = distance(this.fighters.blue, this.fighters.red);
    if (dropReason) {
      item.queueStatus = 'dropped';
      item.dropReason = dropReason;
    }
  }
  private dropBuffered(id: FighterId, reason: ArenaAttackDropReason) {
    const fighter = this.fighters[id];
    const outcomeId = this.bufferedOutcomeId[id];
    if (fighter.buffered === 'punch' || fighter.buffered === 'uppercut') {
      this.resolveOutcome(outcomeId, 'missed', reason);
    }
    fighter.buffered = null;
    fighter.bufferedHand = null;
    fighter.counterpunchBuffered = false;
    this.bufferedOutcomeId[id] = null;
  }
  private finalizeAttackMiss(id: FighterId, attack: Attack) {
    if (attack.hitChecked) return;
    attack.hitChecked = true;
    this.resolveOutcome(attack.outcomeId, 'missed');
    if (id === 'blue') {
      this.blueGloveFloorNs[attack.hand] = Math.max(
        this.blueGloveFloorNs[attack.hand],
        this.latestBlueGloveNs(attack.hand)
      );
    }
  }
  private latestBlueGloveNs(hand: 'L' | 'R'): number {
    return this.blueGloveTrack[hand].at(-1)?.capturedNs ?? 0;
  }
  private hasBlueLiveGloveMotion(attack: Attack): boolean {
    if (this.blueGloveRoundId !== this.roundId || this.blueGloveEpoch === null) return false;
    const track = this.blueGloveTrack[attack.hand];
    if (track.length < 2) return false;
    const latest = track[track.length - 1];
    const recentFloor = Math.max(
      this.blueGloveFloorNs[attack.hand],
      latest.capturedNs - 60_000_000
    );
    let firstPoint = track[track.length - 2].point;
    for (let i = track.length - 2; i >= 0; i--) {
      if (track[i].capturedNs >= recentFloor) firstPoint = track[i].point;
      else break;
    }
    const moveDist = Math.hypot(
      latest.point[0] - firstPoint[0],
      latest.point[1] - firstPoint[1],
      latest.point[2] - firstPoint[2]
    );
    return moveDist > 0.0015;
  }
  private checkBlueLiveGloveContact(
    attack: Attack,
    defenderBefore: ContactPose,
    defenderAfter: ContactPose,
    contactTolerance: number
  ): { x: number; y: number; z: number } | null {
    if (this.blueGloveRoundId !== this.roundId || this.blueGloveEpoch === null) {
      return null;
    }
    const track = this.blueGloveTrack[attack.hand];
    if (track.length === 0) return null;
    const latestNs = track[track.length - 1].capturedNs;
    const defaultWindowFloor = latestNs - 160_000_000;
    const startNs =
      attack.liveGloveCheckedNs !== undefined
        ? Math.max(this.blueGloveFloorNs[attack.hand], attack.liveGloveCheckedNs)
        : Math.max(this.blueGloveFloorNs[attack.hand], defaultWindowFloor);
    const points = track.filter(
      (s) => s.capturedNs >= startNs && latestNs - s.capturedNs <= 260_000_000
    );
    attack.liveGloveCheckedNs = latestNs;
    if (points.length === 0) return null;
    const r = this.rules.questGloveContactRadius ?? 0.0125;
    const half: [number, number, number] = [r, r, r];
    if (points.length === 1) {
      return sweptPointContact(
        points[0].point,
        points[0].point,
        defenderBefore,
        defenderAfter,
        half,
        contactTolerance
      );
    }
    for (let i = 1; i < points.length; i++) {
      const hit = sweptPointContact(
        points[i - 1].point,
        points[i].point,
        defenderBefore,
        defenderAfter,
        half,
        contactTolerance
      );
      if (hit) return hit;
    }
    return null;
  }
  private canAcceptAttack(f: Fighter, kind: AttackKind) {
    const lightHitCancel = this.isLightHitReaction(f);
    const bufferingCounter =
      kind === 'punch' &&
      lightHitCancel &&
      this.clock + epsilon >= f.punchReadyAt - this.rules.counterpunchBuffer;
    if ((!canFighterAttack(f.mode) && !bufferingCounter) || f.guardHeld) return false;
    if (kind === 'uppercut') {
      if (!this.uppercutReady(f)) return false;
    } else if (
      this.clock + epsilon < f.punchRestUntil ||
      this.clock + epsilon < f.punchReadyAt - this.rules.counterpunchBuffer
    )
      return false;
    return !f.buffered || (kind === 'uppercut' && f.buffered === 'punch');
  }
  private startAttack(
    id: FighterId,
    kind: AttackKind,
    preferredHand?: 'L' | 'R',
    outcomeId?: number
  ) {
    const fighter = this.fighters[id];
    fighter.counterpunchBuffered = false;
    fighter.counterpunchUntil = 0;
    if (id === 'red' && this.rules.cpuStateMachineEnabled && this.cpuLockedAttackYaw !== null) {
      fighter.yaw = this.cpuLockedAttackYaw;
    } else if (id === 'red' && this.rules.cpuStateMachineEnabled) {
      // Pursuit yaw is slewed in move(); snapping to facing here is a one-frame pop.
    } else if (!(this.rules.stableFacing && id === 'blue')) {
      fighter.yaw = facing(fighter, this.fighters[id === 'blue' ? 'red' : 'blue']);
    }
    const safeHand = preferredHand === 'L' || preferredHand === 'R' ? preferredHand : undefined;
    const hand =
      safeHand ??
      (kind === 'punch'
        ? this.random() < 0.5
          ? 'L'
          : 'R'
        : fighter.uppercutIndex++ % 2 === 0
          ? 'L'
          : 'R');
    const stock = `Combo_${kind === 'punch' ? 'Punch' : 'Uppercut'}${hand}`;
    const clip = this.questAttackClipSuffix === '_Q' ? `${stock}_Q` : stock;
    const timing = attackTimings.get(clip) ?? attackTiming(stock);
    const yaw = this.effectiveCombatYaw(id);
    if (outcomeId !== undefined) {
      const outcome = this.attackOutcomes.find((entry) => entry.id === outcomeId);
      if (outcome && !outcome.hand) outcome.hand = hand;
    }
    fighter.attack = {
      kind,
      elapsed: 0,
      duration: timing.durationSeconds,
      hitAt: Number(timing.hitCheckSeconds.toFixed(6)),
      hitChecked: false,
      hand,
      step: 0,
      direction: forward(yaw),
      yaw,
      outcomeId,
    };
    this.setAnimation(fighter, 'attack', clip, true);
  }
  private stepUppercuts() {
    const before = {
      blue: { x: this.fighters.blue.x, z: this.fighters.blue.z },
      red: { x: this.fighters.red.x, z: this.fighters.red.z },
    };
    const candidates = { blue: { ...before.blue }, red: { ...before.red } };
    for (const id of ids) {
      const attack = this.fighters[id].attack;
      if (attack?.kind !== 'uppercut') continue;
      const fraction = Math.max(
        0,
        Math.min(
          1,
          (attack.elapsed - this.rules.uppercutStepStart) /
            (this.rules.uppercutStepEnd - this.rules.uppercutStepStart)
        )
      );
      const desired = this.rules.uppercutLunge * fraction;
      const fighter = before[id];
      const other = before[id === 'blue' ? 'red' : 'blue'];
      const travel = pathTravel(
        fighter,
        attack.direction,
        Math.max(0, desired - attack.step),
        this.rules.boundary,
        other,
        this.rules.separation
      );
      candidates[id].x += attack.direction.x * travel;
      candidates[id].z += attack.direction.z * travel;
      attack.step = desired;
    }
    const at = (id: FighterId, t: number) => ({
      x: before[id].x + (candidates[id].x - before[id].x) * t,
      z: before[id].z + (candidates[id].z - before[id].z) * t,
    });
    let alpha = 1;
    if (distance(candidates.blue, candidates.red) < this.rules.separation - epsilon) {
      let lo = 0,
        hi = 1;
      for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) / 2;
        if (distance(at('blue', mid), at('red', mid)) >= this.rules.separation) lo = mid;
        else hi = mid;
      }
      alpha = lo;
    }
    for (const id of ids) Object.assign(this.fighters[id], at(id, alpha));
  }
  private advanceLaunch(fighter: Fighter, ending: boolean) {
    fighter.lift = launchLift(
      fighter.elapsed,
      this.rules.launchDuration,
      this.rules.launchHeight,
      fighter.motionInitialLift
    );
    if (fighter.elapsed + epsilon < this.rules.launchDuration) return;
    fighter.lift = 0;
    const mode = ending ? (fighter.health > 0 ? 'idle' : 'defeat') : 'landing';
    this.setAnimation(
      fighter,
      mode,
      mode === 'idle' ? 'IdleAggro' : mode === 'defeat' ? 'Defeat' : 'HitFront',
      true
    );
  }
  private move(dt: number) {
    const blue = this.fighters.blue;
    const red = this.fighters.red;
    const before = { blue: { x: blue.x, z: blue.z }, red: { x: red.x, z: red.z } };
    const velocity = {} as Record<FighterId, { advance: number; strafe: number }>;
    const dashWorldVel: Partial<Record<FighterId, { vx: number; vz: number }>> = {};
    for (const id of ids) {
      const f = this.fighters[id];
      if (f.dash) {
        const nextElapsed = Math.min(this.rules.dashDuration, f.dash.elapsed + dt);
        const progress =
          this.rules.dashDuration > epsilon
            ? Math.max(0, Math.min(1, nextElapsed / this.rules.dashDuration))
            : 1;
        const ease = 1 - (1 - progress) * (1 - progress);
        const targetMoved = f.dash.travel * ease;
        const stepDist = Math.max(0, targetMoved - f.dash.moved);
        f.dash.elapsed = nextElapsed;
        f.dash.moved = targetMoved;
        dashWorldVel[id] = {
          vx: dt > epsilon ? f.dash.direction.x * (stepDist / dt) : 0,
          vz: dt > epsilon ? f.dash.direction.z * (stepDist / dt) : 0,
        };
        velocity[id] = { advance: 0, strafe: 0 };
        continue;
      }
      const free = ['idle', 'walk', 'guard', 'guard-exit'].includes(f.mode);
      const cpu = id === 'red' && this.rules.cpuEnabled;
      const analog = this.analog[id];
      let advance = free
        ? cpu
          ? this.cpuMovement()
          : analog !== null
            ? analog.advance
            : Number(this.held[id].advance)
        : 0;
      // Style punches step in during the clip windup, then stop at connect range.
      if (
        cpu &&
        f.attack?.kind === 'punch' &&
        this.cpuCloseOnTell &&
        f.attack.elapsed < f.attack.hitAt &&
        distance(f, this.fighters[id === 'red' ? 'blue' : 'red']) > 0.1
      ) {
        advance = 1;
      }
      const strafe = free
        ? cpu
          ? this.rules.cpuStateMachineEnabled
            ? this.cpuStrafe()
            : this.clock < this.cpuRecoveryUntil
              ? this.cpuAttacks % 2 === 0
                ? 1
                : -1
              : 0
          : analog !== null
            ? analog.strafe
            : Number(this.held[id].strafeLeft) - Number(this.held[id].strafeRight)
        : 0;
      const cpuSpeedScale = cpu && this.rules.cpuStateMachineEnabled ? this.cpuWalkScale : 1;
      const scale =
        (this.rules.speed * cpuSpeedScale * (f.mode === 'guard' ? this.rules.guardSpeed : 1)) /
        Math.max(1, Math.hypot(advance, strafe));
      velocity[id] = { advance: advance * scale, strafe: strafe * scale };
    }
    const recoil = this.redRecoil;
    if (recoil && red.mode === 'hit') {
      const window = this.rules.lightHitLock;
      const from = Math.min(1, recoil.elapsed / window);
      recoil.elapsed += dt;
      const to = Math.min(1, recoil.elapsed / window);
      const speed = (recoil.travel * ((1 - from) ** 2 - (1 - to) ** 2)) / dt;
      dashWorldVel.red = { vx: recoil.direction.x * speed, vz: recoil.direction.z * speed };
      if (to >= 1) this.redRecoil = null;
    } else {
      this.redRecoil = null;
    }
    const useLinear = this.rules.stableFacing || !!dashWorldVel.blue || !!dashWorldVel.red;
    const positions = useLinear
      ? this.stepLinearMovement(
          before,
          {
            blue:
              dashWorldVel.blue ??
              (() => {
                const fwd = forward(blue.yaw);
                const left = { x: fwd.z, z: -fwd.x };
                return {
                  vx: fwd.x * velocity.blue.advance + left.x * velocity.blue.strafe,
                  vz: fwd.z * velocity.blue.advance + left.z * velocity.blue.strafe,
                };
              })(),
            red:
              dashWorldVel.red ??
              (() => {
                const fwd = forward(facing(red, blue));
                const left = { x: fwd.z, z: -fwd.x };
                return {
                  vx: fwd.x * velocity.red.advance + left.x * velocity.red.strafe,
                  vz: fwd.z * velocity.red.advance + left.z * velocity.red.strafe,
                };
              })(),
          },
          dt
        )
      : arenaMovement(before, velocity, dt, this.rules);
    for (const id of ids) Object.assign(this.fighters[id], positions[id]);
    for (const id of ids) {
      const f = this.fighters[id],
        v = velocity[id];
      if (id === 'red' && f.mode !== 'idle' && f.mode !== 'walk') {
        this.redLocoCandidate = null;
        this.redLocoCandidateSeconds = 0;
      }
      if (f.mode !== 'guard') this.guardMoveSeconds[id] = 0;
      if (!['idle', 'walk', 'guard', 'guard-exit'].includes(f.mode)) continue;
      if (
        id === 'red' &&
        this.rules.cpuStateMachineEnabled &&
        this.cpuAiState === 'telegraph' &&
        this.cpuTelegraph
      ) {
        f.yaw = slewYaw(f.yaw, this.cpuTelegraph.committedYaw, dt, this.rules.cpuTurnDegPerSec);
        continue;
      }
      if (id === 'red' && this.rules.cpuStateMachineEnabled) {
        f.yaw = slewYaw(f.yaw, facing(f, this.fighters.blue), dt, this.rules.cpuTurnDegPerSec);
      } else if (!(this.rules.stableFacing && id === 'blue')) {
        f.yaw = facing(f, this.fighters[id === 'blue' ? 'red' : 'blue']);
      }
      if (f.dash) {
        if (f.dash.elapsed + epsilon >= this.rules.dashDuration) {
          f.dash = null;
          const analog = this.analog[id];
          const hasWalkIntent =
            Math.hypot(
              analog !== null ? analog.advance : Number(this.held[id].advance),
              analog !== null
                ? analog.strafe
                : Number(this.held[id].strafeLeft) - Number(this.held[id].strafeRight)
            ) > epsilon;
          if (!hasWalkIntent) this.setAnimation(f, 'idle', 'IdleAggro');
        } else {
          this.setAnimation(f, 'walk', f.dash.clip);
        }
        continue;
      }
      if (f.mode === 'guard-exit') continue;
      const moving = distance(f, before[id]) > epsilon;
      if (f.mode === 'guard') {
        const blockEnterPlaying =
          f.clip === 'BlockEnter' && f.guardElapsed + epsilon < clipDuration('BlockEnter');
        const blockHitPlaying =
          f.clip === 'BlockHit' && f.elapsed + epsilon < clipDuration('BlockHit');
        // Hit detection can flip to holding before BlockEnter's 0.10s clip finishes.
        if (blockEnterPlaying || blockHitPlaying || f.guardState === 'raising') continue;
        const axisActive = Math.abs(v.strafe) > epsilon || Math.abs(v.advance) > epsilon;
        this.guardMoveSeconds[id] = axisActive ? this.guardMoveSeconds[id] + dt : 0;
        const cpuGuardSteady =
          id === 'red' && this.rules.cpuStateMachineEnabled && this.cpuAiState === 'guard';
        const guardLocomotionReady =
          !cpuGuardSteady && this.guardMoveSeconds[id] + epsilon >= GUARD_CLIP_DWELL_S;
        this.setAnimation(
          f,
          'guard',
          !guardLocomotionReady
            ? 'BlockHold'
            : Math.abs(v.strafe) > epsilon
              ? v.strafe > 0
                ? 'BlockStrafeLeft'
                : 'BlockStrafeRight'
              : 'BlockAdvance'
        );
      } else if (id === 'red' && this.rules.cpuStateMachineEnabled) {
        this.applyRedDisplayedLocomotion(f, before[id], dt);
      } else
        this.setAnimation(
          f,
          moving ? 'walk' : 'idle',
          !moving
            ? 'IdleAggro'
            : v.strafe !== 0
              ? v.strafe > 0
                ? 'StrafeLeft'
                : 'StrafeRight'
              : v.advance > 0
                ? 'WalkForward'
                : 'WalkBackward'
        );
    }
  }

  /** Walk/idle clips from Red's actual displacement on the yaw shown this frame. */
  private applyRedDisplayedLocomotion(f: Fighter, origin: ArenaPoint, dt: number) {
    const dx = f.x - origin.x;
    const dz = f.z - origin.z;
    const fwd = forward(f.yaw);
    const left = { x: fwd.z, z: -fwd.x };
    const invDt = dt > epsilon ? 1 / dt : 0;
    const forwardSpeed = (dx * fwd.x + dz * fwd.z) * invDt;
    const leftSpeed = (dx * left.x + dz * left.z) * invDt;
    const speed = Math.hypot(forwardSpeed, leftSpeed);
    const threshold = f.mode === 'walk' ? CPU_LOCO_STOP_SPEED : CPU_LOCO_START_SPEED;
    let desired = 'IdleAggro';
    if (speed + epsilon >= threshold) {
      desired =
        Math.abs(leftSpeed) > Math.abs(forwardSpeed)
          ? leftSpeed >= 0
            ? 'StrafeLeft'
            : 'StrafeRight'
          : forwardSpeed >= 0
            ? 'WalkForward'
            : 'WalkBackward';
    }
    const mode: FighterMode = desired === 'IdleAggro' ? 'idle' : 'walk';
    if (f.clip === desired && f.mode === mode) {
      this.redLocoCandidate = null;
      this.redLocoCandidateSeconds = 0;
      return;
    }
    const elapsed = (this.redLocoCandidate === desired ? this.redLocoCandidateSeconds : 0) + dt;
    if (elapsed + epsilon >= CPU_LOCO_SWITCH_DWELL_S) {
      this.redLocoCandidate = null;
      this.redLocoCandidateSeconds = 0;
      this.setAnimation(f, mode, desired);
      return;
    }
    this.redLocoCandidate = desired;
    this.redLocoCandidateSeconds = elapsed;
  }

  private applyCombatDamage(fighter: Fighter, amount: number) {
    fighter.health = Math.max(0, fighter.health - amount);
    if (this.tutorialFloorHealth > 0) {
      fighter.health = Math.max(this.tutorialFloorHealth, fighter.health);
    }
  }
  private exhaustGuard(f: Fighter) {
    f.guardState = 'exhausted';
    f.guardHeld = false;
    f.guardNeedsRelease = true;
    f.guardRecoveryRemaining = this.rules.combatFeelEnabled
      ? this.rules.guardBreakStaggerDuration
      : this.rules.guardRecovery;
    f.guardRegenAt = this.clock + this.rules.guardRegenDelay;
    this.setAnimation(
      f,
      'guard-break',
      this.rules.combatFeelEnabled && f === this.fighters.red ? 'HitFront' : 'BlockExit',
      true
    );
  }
  private advanceDefense(id: FighterId, dt: number) {
    const f = this.fighters[id];
    f.guardRecoveryRemaining = Math.max(0, f.guardRecoveryRemaining - dt);
    if (f.mode === 'guard') {
      if (!f.guardHeld) {
        f.guardState = 'lowering';
        f.guardElapsed = 0;
        this.setAnimation(f, 'guard-exit', 'BlockExit', true);
        return;
      }
      f.guardElapsed = f.guardState === 'raising' ? f.elapsed : f.guardElapsed + dt;
      if (!this.rules.staminaUnifiedEnabled) {
        f.guardStamina = Math.max(
          0,
          f.guardStamina - this.rules.guardDrain * Math.min(dt, f.elapsed)
        );
        f.guardRegenAt = this.clock + this.rules.guardRegenDelay;
        if (f.guardStamina <= epsilon) this.exhaustGuard(f);
      }
      if (
        f.mode === 'guard' &&
        f.guardStamina > epsilon &&
        f.guardState === 'raising' &&
        f.guardElapsed + epsilon >= this.rules.guardStartup
      ) {
        f.guardState = 'holding';
      }
      // Quest guardStartup (0.05s) arms blocking before BlockEnter (0.10s) visually finishes.
      if (
        f.mode === 'guard' &&
        f.guardState === 'holding' &&
        f.clip === 'BlockEnter' &&
        f.guardElapsed + epsilon >= clipDuration('BlockEnter')
      ) {
        this.setAnimation(f, 'guard', 'BlockHold', true);
      }
    } else if (f.mode === 'guard-exit') {
      f.guardElapsed += dt;
      if (f.guardElapsed + epsilon >= this.rules.guardExit) {
        f.guardState = 'off';
        const next = f.buffered;
        const nextHand = f.bufferedHand ?? undefined;
        const nextOutcomeId = this.bufferedOutcomeId[id] ?? undefined;
        f.buffered = null;
        f.bufferedHand = null;
        this.bufferedOutcomeId[id] = null;
        this.setAnimation(f, 'idle', 'IdleAggro');
        if (next === 'jump-back') this.jumpBack(id);
        else if (next === 'punch' && this.clock + epsilon < f.punchReadyAt) {
          f.buffered = 'punch';
          f.bufferedHand = nextHand ?? null;
          f.counterpunchBuffered = true;
          f.counterpunchUntil = f.punchReadyAt + this.rules.counterpunchBuffer;
          this.bufferedOutcomeId[id] = nextOutcomeId ?? null;
        } else if (next) this.startAttack(id, next, nextHand, nextOutcomeId);
      }
    } else if (f.mode === 'guard-break' && f.guardRecoveryRemaining <= epsilon) {
      f.guardState = 'off';
      this.setAnimation(f, 'idle', 'IdleAggro');
    }
    if (this.rules.staminaUnifiedEnabled) {
      if (this.clock > f.guardRegenAt && f.guardStamina < this.rules.guardCapacity) {
        f.guardStamina = Math.min(
          this.rules.guardCapacity,
          f.guardStamina + this.rules.guardRegen * Math.min(dt, this.clock - f.guardRegenAt)
        );
      }
      if (f.guardStamina + epsilon >= this.rules.guardCapacity) {
        f.guardStamina = this.rules.guardCapacity;
        f.staminaExhausted = false;
        f.guardNeedsRelease = false;
      }
    } else if (
      ['idle', 'walk', 'attack', 'hit', 'landing', 'guard-exit', 'guard-break'].includes(f.mode) &&
      !f.guardHeld &&
      this.clock > f.guardRegenAt
    ) {
      f.guardStamina = Math.min(
        this.rules.guardCapacity,
        f.guardStamina + this.rules.guardRegen * Math.min(dt, this.clock - f.guardRegenAt)
      );
    }
    if (f.mode === 'hop' && f.hop) {
      const h = f.hop;
      const t = Math.max(
        0,
        Math.min(1, (f.elapsed - this.rules.hopPreparation) / this.rules.hopFlight)
      );
      const target = h.travel * (1 - Math.pow(1 - t, 3));
      const moved = distance(f, h.start);
      const travel = pathTravel(
        f,
        h.direction,
        Math.max(0, target - moved),
        this.rules.boundary,
        this.fighters[id === 'blue' ? 'red' : 'blue'],
        this.rules.separation
      );
      f.x += h.direction.x * travel;
      f.z += h.direction.z * travel;
      f.lift = hopLift(
        f.elapsed,
        this.rules.hopPreparation,
        this.rules.hopFlight,
        this.rules.hopHeight
      );
      if (f.elapsed + epsilon >= this.rules.hopDuration) {
        f.lift = 0;
        f.hop = null;
        this.setAnimation(f, 'idle', 'IdleAggro');
      }
    } else if (f.mode === 'settling') this.advanceSettling(f, false);
  }
  private advanceSettling(f: Fighter, ending: boolean) {
    f.lift = settlingLift(f.elapsed, this.rules.settleDuration, f.motionInitialLift);
    if (f.elapsed + epsilon < this.rules.settleDuration) return;
    f.lift = 0;
    const mode = ending ? (f.health > 0 ? 'idle' : 'defeat') : 'hit';
    this.setAnimation(
      f,
      mode,
      mode === 'idle' ? 'IdleAggro' : mode === 'defeat' ? 'Defeat' : 'HitFrontFast',
      true
    );
    f.staggerUntil = this.clock + this.rules.punchDefenseLock;
    f.punchReadyAt = this.clock + this.rules.counterpunchRecovery;
  }
  private observeCPUOpponent() {
    if (!this.rules.cpuEnabled) return;
    const blue = this.fighters.blue;
    if (!blue.attack) {
      this.cpuObservedAttack = null;
      return;
    }
    if (this.cpuObservedAttack === blue.animationId) return;
    // React to a visible clip, never held controls or the player's buffered next move.
    this.cpuObservedAttack = blue.animationId;
    this.cpuReactAt =
      this.clock +
      (blue.attack.kind === 'punch' ? this.rules.cpuGuardReaction : this.rules.cpuReaction);
    this.cpuDefenseDone = false;
    this.cpuReactiveDashRolled = false;
    this.cpuThreats++;
  }
  private cpuThreatStride(value: number | undefined, fallback: number) {
    if (value === undefined || !Number.isFinite(value)) return fallback;
    return Math.max(2, Math.floor(value));
  }
  private sampleCpuWalkScale() {
    const slow = this.rules.cpuWalkSlowRatio ?? this.rules.cpuMaxSpeedRatio;
    const fast = this.rules.cpuWalkFastRatio ?? this.rules.cpuMaxSpeedRatio;
    const chance = this.rules.cpuWalkSlowChance;
    if (chance === undefined || !(chance < 1)) {
      this.cpuWalkScale = this.rules.cpuMaxSpeedRatio;
      return;
    }
    if (!(chance > 0)) {
      this.cpuWalkScale = fast;
      return;
    }
    this.cpuWalkScale = this.random() < chance ? slow : fast;
  }
  /** Spacing dash only. It does not set head evasion, so a punch that still connects hits. */
  private tryCpuStrafeDash() {
    const strafe = this.cpuStrafeDir === 0 ? 1 : this.cpuStrafeDir;
    return this.dash({ advance: 0, strafe }, this.roundId, 'red');
  }
  private commitCpuDash() {
    this.cpuDefenseDone = true;
    this.cpuNonAttackStreak += 1;
    this.cpuAiState = 'reset';
    this.cpuStateUntil = this.clock + this.rules.cpuResetWindow;
  }
  private tryCpuReactiveDash() {
    const chance = this.rules.cpuReactiveDashChance ?? 0;
    if (!(chance > 0) || this.cpuReactiveDashRolled) return;
    this.cpuReactiveDashRolled = true;
    if (this.random() >= chance || !this.tryCpuStrafeDash()) return;
    this.commitCpuDash();
  }
  private cpuEvades() {
    const attack = this.fighters.blue.attack;
    const stride = this.cpuThreatStride(this.rules.cpuEvadeThreatStride, 4);
    return (
      attack &&
      !attack.hitChecked &&
      this.clock + epsilon >= this.cpuReactAt &&
      this.cpuThreats % stride === 0
    );
  }
  private cpuCanRetreat() {
    const red = this.fighters.red,
      dir = forward(facing(red, this.fighters.blue));
    return (
      pathTravel(
        red,
        { x: -dir.x, z: -dir.z },
        this.rules.hopTravel,
        this.rules.boundary,
        this.fighters.blue,
        this.rules.separation
      ) >= this.rules.hopMinimum
    );
  }
  private resetCpuStateMachine() {
    this.cpuTelegraph = null;
    this.cpuLockedAttackYaw = null;
    this.cpuAiState = 'approach';
    this.cpuStateUntil = this.clock + this.rules.cpuFirstDelay;
    this.cpuStrafeDir = 1;
    this.cpuNonAttackStreak = 0;
    this.cpuReactiveDashRolled = false;
    this.cpuShellActive = false;
    this.cpuShellRollAt = 0;
    this.cpuSidestepRollAt = 0;
    this.cpuCounterQueued = false;
    this.cpuComboQueued = false;
    this.cpuComboWindup = false;
    this.cpuWhiffQueued = false;
    this.cpuStringCount = 0;
    this.cpuShellBlocks = 0;
    this.cpuCloseOnTell = false;
    this.cpuBlueQuietSince = 0;
    this.cpuBlueSawAttack = false;
    this.cpuBrawling = false;
    this.cpuDisengagePending = false;
    this.guardMoveSeconds = { blue: 0, red: 0 };
    this.redLocoCandidate = null;
    this.redLocoCandidateSeconds = 0;
    this.sampleCpuWalkScale();
  }

  private cpuStaminaThin() {
    if (!(this.cpuChance(this.rules.cpuShellChance) > 0) || this.cpuBrawling) return false;
    const red = this.fighters.red;
    if (red.guardHeld || this.cpuShellActive || this.cpuArmorReady()) return false;
    return (
      red.staminaExhausted ||
      red.guardStamina < (this.rules.cpuShellStaminaFloor ?? 40) ||
      this.uppercutReady(this.fighters.blue)
    );
  }
  private cpuNeedsSpace(d: number) {
    return this.cpuStaminaThin() && d < this.rules.reach + 0.08;
  }
  /** Normal/Hard only. Easy has no shell chance, so this never changes its spacing or RNG. */
  private cpuStyleActive() {
    return this.cpuChance(this.rules.cpuShellChance) > 0;
  }
  private cpuOffenseWindowOpen() {
    if (this.cpuArmorReady() || this.fighters.blue.guardHeld) return true;
    if (this.fighters.blue.attack) return false;
    // A player who has not punched yet is not a mash. Waiting for a quiet gap turtles.
    if (!this.cpuBlueSawAttack) return true;
    return this.cpuBlueQuietSince > 0 && this.clock >= this.cpuBlueQuietSince + 0.48;
  }
  /**
   * Stand where a Quest punch still connects (~0.118) but a retreat hop still clears
   * separation. Step into connect range only while a counter can survive the mash.
   * Returns null for Easy and the phone CPU.
   */
  private cpuPocketDrive(d: number): number | null {
    if (!this.cpuStyleActive()) return null;
    if (this.cpuOffenseQueued() && this.cpuOffenseWindowOpen()) {
      if (d > 0.1) return 1;
      if (d < 0.094) return -0.45;
      return 0;
    }
    // Regen takes about 3s. A full retreat at Hard speed matches the player and the round stalls.
    // Hop when they arrive; only creep off the separation floor.
    if (this.cpuStaminaThin()) return d < 0.098 ? -0.4 : 0;
    if (d < 0.106) return -0.9;
    if (d > 0.116) return 0.85;
    return 0;
  }
  private cpuMovement() {
    const d = distance(this.fighters.red, this.fighters.blue);
    if (!canFighterBeHit(this.fighters.blue.mode)) return 0;
    if (!this.rules.cpuStateMachineEnabled) {
      if (d < this.rules.cpuMinimumRange) return -1;
      return d > this.rules.cpuPreferredRange ? 1 : 0;
    }
    if (this.cpuAiState === 'telegraph') {
      // The idle tell is long enough to close the last couple of centimetres.
      return this.cpuCloseOnTell && d > 0.098 ? 1 : 0;
    }
    if (
      this.cpuAiState === 'hit-react' ||
      this.cpuAiState === 'stagger' ||
      this.cpuAiState === 'defeated'
    ) {
      return 0;
    }
    const pocket = this.cpuPocketDrive(d);
    if (pocket !== null) return pocket;
    switch (this.cpuAiState) {
      case 'recover':
        return 0;
      case 'reset':
        if (this.cpuStaminaThin()) return d < this.rules.reach + 0.08 ? -1 : 0;
        return d < this.rules.cpuPreferredRange + this.rules.cpuHoldRangeTolerance ? -0.7 : 0;
      case 'hold-range':
        if (this.cpuStaminaThin()) return d < this.rules.reach + 0.08 ? -1 : 0;
        if (d < this.rules.cpuMinimumRange) return -0.75;
        if (d > this.rules.cpuPreferredRange + this.rules.cpuHoldRangeTolerance) return 0.7;
        return 0;
      case 'guard':
        return d < this.rules.cpuMinimumRange ? -0.5 : 0;
      case 'approach':
      default:
        if (this.cpuStaminaThin()) return d < this.rules.reach + 0.08 ? -1 : 0;
        if (d < this.rules.cpuMinimumRange) return -1;
        return d > this.rules.cpuPreferredRange + this.rules.cpuHoldRangeTolerance ? 1 : 0;
    }
  }

  private cpuStrafe() {
    if (!canFighterBeHit(this.fighters.blue.mode)) return 0;
    if (this.cpuStyleActive()) {
      // A full-speed orbit walks into the rope, and a hop from the rope has no path.
      if (!this.cpuCanRetreat()) return this.cpuStrafeDir * 0.9;
      const d = distance(this.fighters.red, this.fighters.blue);
      if (this.cpuPocketDrive(d) === 0) return this.cpuStrafeDir * 0.22;
      return this.cpuStrafeDir * 0.15;
    }
    if (this.cpuNeedsSpace(distance(this.fighters.red, this.fighters.blue))) {
      return this.cpuStrafeDir * 0.9;
    }
    if (this.cpuAiState === 'hold-range') return this.cpuStrafeDir * 0.42;
    if (this.cpuAiState === 'reset') return this.cpuStrafeDir * 0.65;
    if (this.cpuAiState === 'guard') return this.cpuStrafeDir * 0.35;
    return 0;
  }

  private cpuChance(value: number | undefined) {
    return value !== undefined && Number.isFinite(value) && value > 0 ? value : 0;
  }
  private cpuStunChainLimit(id: FighterId) {
    if (id !== 'red') return this.rules.antiStunlockMaxChain;
    const custom = this.rules.cpuStunChainMax;
    if (custom === undefined || !Number.isFinite(custom)) return this.rules.antiStunlockMaxChain;
    return Math.max(1, Math.floor(custom));
  }
  private cpuOffenseQueued() {
    return this.cpuCounterQueued || this.cpuComboWindup || this.cpuWhiffQueued;
  }
  /** Style rolls never run unless that Normal/Hard field is set, so Easy keeps its random sequence. */
  private noteCpuBlockedPunch() {
    const chance = this.cpuChance(this.rules.cpuCounterChance);
    if (!(chance > 0)) return;
    this.cpuShellBlocks += 1;
    const need = Math.max(1, Math.floor(this.rules.cpuCounterAfterBlocks ?? 1));
    if (
      !this.cpuCounterQueued &&
      this.cpuShellBlocks >= need &&
      (chance >= 1 || this.random() < chance)
    ) {
      // Keep the shell up. Dropping it here starts a tell the next immediate punch cancels.
      this.cpuCounterQueued = true;
    }
    if (this.fighters.red.guardStamina <= this.rules.guardPunchCost + epsilon) {
      this.cpuCounterQueued = true;
      this.tryCpuDisengage();
    }
  }
  private cpuStyleMayTelegraph(distanceToBlue: number) {
    if (!(this.cpuChance(this.rules.cpuShellChance) > 0)) return true;
    return this.cpuCanReleaseOffense(distanceToBlue);
  }
  /**
   * A tell may start here. Blue's immediate punch reaches ~0.118 and the CPU punch
   * connects nearer 0.100; the idle windup and punch step close that gap.
   */
  private cpuPunchConnects(distanceToBlue: number) {
    return distanceToBlue <= 0.112;
  }
  private cpuArmorReady() {
    return (
      this.rules.cpuArmorCounter === true &&
      this.clock + epsilon < this.fighters.red.hyperArmorUntil
    );
  }
  private noteCpuBlueAttackClock() {
    const attack = this.fighters.blue.attack;
    if (attack) {
      this.cpuBlueSawAttack = true;
      this.cpuBlueQuietSince = 0;
      return;
    }
    if (this.cpuBlueSawAttack && this.cpuBlueQuietSince === 0) this.cpuBlueQuietSince = this.clock;
  }
  private cpuCanReleaseOffense(distanceToBlue: number) {
    if (!this.cpuPunchConnects(distanceToBlue)) return false;
    if (this.cpuArmorReady()) return true;
    // Finish the visible shell before cashing a counter. Armor still punches through.
    if (
      this.cpuShellActive &&
      this.fighters.red.guardHeld &&
      this.fighters.red.guardStamina > this.rules.guardPunchCost + epsilon
    ) {
      return false;
    }
    if (this.fighters.blue.guardHeld) return true;
    if (this.fighters.blue.attack) return false;
    if (!this.cpuBlueSawAttack) return true;
    return this.cpuBlueQuietSince > 0 && this.clock >= this.cpuBlueQuietSince + 0.48;
  }
  /** A Quest punch that has not resolved yet. Dropping the shell on this tick turns it into a clean hit. */
  private cpuLiveBluePunch() {
    const attack = this.fighters.blue.attack;
    return !!attack && !attack.hitChecked;
  }
  /**
   * Holding blocks. A style CPU's buffered retreat also covers the short BlockExit,
   * so the punch that is already in flight does not skip the guard. An empty guard
   * still breaks on the next punch.
   */
  private cpuGuardCoversPunch(defender: FighterId) {
    const fighter = this.fighters[defender];
    if (fighter.guardState === 'holding') return true;
    return (
      defender === 'red' &&
      this.cpuStyleActive() &&
      fighter.mode === 'guard-exit' &&
      fighter.buffered === 'jump-back' &&
      fighter.guardStamina > epsilon
    );
  }
  /** Leave reach before the next punch breaks the guard. The queued counter stays queued. */
  private tryCpuDisengage() {
    const red = this.fighters.red;
    if (this.cpuLiveBluePunch()) {
      this.cpuDisengagePending = true;
      if (red.guardHeld) this.cpuGuardUntil = Math.max(this.cpuGuardUntil, this.clock + 0.15);
      return false;
    }
    this.cpuDisengagePending = false;
    if (!this.cpuCanRetreat()) {
      this.cpuStrafeDir = -this.cpuStrafeDir;
      if (red.guardHeld) {
        this.cpuGuardUntil = Math.min(this.cpuGuardUntil, this.clock + 0.25);
        this.cpuAiState = 'guard';
      }
      return false;
    }
    if (red.guardHeld) this.block(false, 'red');
    this.cpuShellActive = false;
    if (this.cpuCanRetreat() && this.jumpBack('red')) {
      this.cpuNonAttackStreak += 1;
      this.cpuAiState = 'reset';
      this.cpuStateUntil = this.clock + Math.max(0.22, this.rules.cpuResetWindow * 0.45);
      return true;
    }
    if (this.tryCpuStrafeDash()) {
      this.commitCpuDash();
      return true;
    }
    // No way out. Keep the guard so the next punch breaks it instead of landing clean.
    if (this.block(true, 'red')) {
      this.cpuShellActive = true;
      this.cpuShellBlocks = 0;
      this.cpuGuardUntil = this.clock + 0.35;
      this.cpuAiState = 'guard';
      this.cpuStateUntil = this.cpuGuardUntil;
    }
    return false;
  }
  private recoverRedAfterHit() {
    if (this.cpuArmorReady()) {
      this.cpuCounterQueued = true;
      this.recoverCPU();
      return;
    }
    if (!this.tryCpuCover()) this.recoverCPU();
  }
  private noteCpuComboChain() {
    const chance = this.cpuChance(this.rules.cpuComboChance);
    const max = this.rules.cpuComboMax ?? 1;
    if (!(chance > 0) || max < 2) return;
    if (this.cpuStringCount + 1 >= max) {
      this.cpuStringCount = 0;
      return;
    }
    if (this.random() < chance) {
      this.cpuComboQueued = true;
      this.cpuStringCount += 1;
    } else this.cpuStringCount = 0;
  }
  private noteCpuWhiff() {
    const chance = this.cpuChance(this.rules.cpuWhiffPunishChance);
    if (!(chance > 0) || this.cpuWhiffQueued || this.cpuCounterQueued) return;
    const red = this.fighters.red;
    if (!['idle', 'walk'].includes(red.mode) || red.guardHeld || red.attack) return;
    if (distance(red, this.fighters.blue) > this.rules.reach + 0.02) return;
    if (this.random() < chance) this.cpuWhiffQueued = true;
  }
  private tryCpuCover() {
    const chance = this.cpuChance(this.rules.cpuCoverChance);
    if (!(chance > 0)) return false;
    const red = this.fighters.red;
    if (!red.lightHitReaction || red.staminaExhausted) return false;
    if (red.guardStamina < (this.rules.cpuShellStaminaFloor ?? 40)) return false;
    if (this.random() >= chance) return false;
    if (!this.block(true, 'red')) return false;
    const hold = Math.max(0.45, Math.min(this.rules.cpuShellSeconds ?? 0.55, 1.2));
    this.cpuGuardUntil = this.clock + hold;
    this.cpuShellActive = true;
    this.cpuShellBlocks = 0;
    this.cpuAiState = 'guard';
    this.cpuStateUntil = this.cpuGuardUntil;
    return true;
  }
  private maybeProactiveDefense() {
    const shellChance = this.cpuChance(this.rules.cpuShellChance);
    const stepChance = this.cpuChance(this.rules.cpuSidestepChance);
    if (!(shellChance > 0) && !(stepChance > 0)) return;
    if (!this.rules.cpuStateMachineEnabled) return;
    const red = this.fighters.red;
    const blue = this.fighters.blue;
    if (this.cpuTelegraph || red.attack || red.guardHeld) return;
    if (['hit-react', 'stagger', 'defeated', 'attack', 'telegraph'].includes(this.cpuAiState))
      return;
    if (!['idle', 'walk'].includes(red.mode) || !canFighterBeHit(blue.mode)) return;
    const d = distance(red, blue);
    const floor = this.rules.cpuShellStaminaFloor ?? 40;
    const uppercutThreat = this.uppercutReady(blue);
    const lowStamina = red.staminaExhausted || red.guardStamina < floor;
    if (uppercutThreat) this.cpuBrawling = false;
    // Armor still shells while it closes. The counter drops the guard on the tick the tell starts.
    // Sidestep only when a shell cannot answer the threat. A sidestep inside reach is still a hit.
    if (
      stepChance > 0 &&
      (uppercutThreat || lowStamina) &&
      this.cpuNonAttackStreak < 2 &&
      d <= this.rules.reach + 0.07 &&
      d > this.rules.reach + 0.008 &&
      this.clock >= this.cpuSidestepRollAt &&
      red.guardStamina >= this.rules.dashStaminaCost
    ) {
      this.cpuSidestepRollAt = this.clock + 0.85;
      if (stepChance >= 1 || this.random() < stepChance) {
        if (!lowStamina && this.tryCpuStrafeDash()) {
          this.commitCpuDash();
          return;
        }
        if (this.cpuCanRetreat() && this.jumpBack('red')) {
          this.cpuNonAttackStreak += 1;
          this.cpuAiState = 'reset';
          this.cpuStateUntil = this.clock + Math.max(0.22, this.rules.cpuResetWindow * 0.45);
          return;
        }
      }
    }
    // Hop back through the stamina gap. The player walks faster than Normal, so one hop is not enough.
    if (shellChance > 0 && (lowStamina || uppercutThreat) && d < this.rules.reach + 0.05) {
      if (!this.cpuCanRetreat()) this.cpuStrafeDir = -this.cpuStrafeDir;
    }
    if (
      shellChance > 0 &&
      (lowStamina || uppercutThreat) &&
      d < this.rules.reach + 0.05 &&
      this.cpuCanRetreat() &&
      this.jumpBack('red')
    ) {
      this.cpuNonAttackStreak += 1;
      this.cpuAiState = 'reset';
      this.cpuStateUntil = this.clock + Math.max(0.22, this.rules.cpuResetWindow * 0.45);
      return;
    }
    if (!(shellChance > 0) || lowStamina || uppercutThreat) return;
    // Faster CPUs cross the punch band before a 0.05s guard startup finishes, so they raise earlier.
    const shellLead = 0.02 + Math.max(0, (this.rules.cpuMaxSpeedRatio ?? 0.78) - 0.78) * 0.15;
    if (d > this.rules.reach + shellLead) return;
    if (this.clock < this.cpuShellRollAt) return;
    this.cpuShellRollAt = this.clock + 0.35;
    if (shellChance < 1 && this.random() >= shellChance) return;
    if (!this.block(true, 'red')) return;
    const hold = Math.max(0.45, this.rules.cpuShellSeconds ?? 0.8);
    this.cpuGuardUntil = this.clock + hold;
    this.cpuShellActive = true;
    this.cpuShellBlocks = 0;
    this.cpuAiState = 'guard';
    this.cpuStateUntil = this.cpuGuardUntil;
  }
  private startQueuedCpuOffense(red: Fighter, blue: Fighter) {
    const combo = this.cpuComboWindup;
    const whiff = this.cpuWhiffQueued;
    const counter = this.cpuCounterQueued;
    if (!combo && !whiff && !counter) return false;
    if (!canFighterBeHit(blue.mode)) return false;
    if (!['idle', 'walk', 'guard', 'guard-exit'].includes(red.mode)) return false;
    const gap = distance(red, blue);
    // In the pocket a mash cancels the tell on the same tick. Release only in a real window.
    if (!this.cpuCanReleaseOffense(gap)) return false;
    if (red.guardHeld) this.block(false, 'red');
    const windup = combo
      ? (this.rules.cpuComboWindow ?? 0.24)
      : (this.rules.cpuCounterWindow ?? 0.26);
    if (!this.beginCpuTelegraph(red, blue, false, windup)) return false;
    this.cpuBrawling = false;
    this.cpuComboWindup = false;
    this.cpuWhiffQueued = false;
    this.cpuCounterQueued = false;
    this.cpuShellActive = false;
    return true;
  }
  private defendCPU() {
    if (!this.rules.cpuEnabled) return;
    const red = this.fighters.red,
      attack = this.fighters.blue.attack;
    this.noteCpuBlueAttackClock();
    // Armor is the only time style CPUs skip a shell to walk in and punch.
    this.cpuBrawling = this.cpuArmorReady() && !this.uppercutReady(this.fighters.blue);
    if (this.cpuDisengagePending && !this.cpuLiveBluePunch()) {
      this.cpuDisengagePending = false;
      this.tryCpuDisengage();
    }
    if (red.guardHeld && this.clock >= this.cpuGuardUntil) {
      const shellEnded = this.cpuShellActive && this.cpuChance(this.rules.cpuShellChance) > 0;
      if (shellEnded && this.cpuLiveBluePunch()) {
        this.cpuCounterQueued = true;
        this.cpuDisengagePending = true;
        this.cpuGuardUntil = this.clock + 0.15;
      } else {
        if (shellEnded) {
          this.cpuCounterQueued = true;
          // The shell timer is over, so the "finish the shell" hold must not block this release.
          this.cpuShellActive = false;
          const gap = distance(red, this.fighters.blue);
          if (this.cpuCanReleaseOffense(gap)) this.block(false, 'red');
          else if (!this.tryCpuDisengage()) this.block(false, 'red');
        } else this.block(false, 'red');
        this.cpuShellActive = false;
      }
    }
    if (red.guardNeedsRelease) this.block(false, 'red');
    if (this.rules.cpuStateMachineEnabled && this.cpuAiState === 'telegraph') return;
    this.maybeProactiveDefense();
    if (
      !attack ||
      attack.hitChecked ||
      this.cpuDefenseDone ||
      this.clock + epsilon < this.cpuReactAt
    )
      return;
    if (this.uppercutReady(red)) return;
    const blockStride = this.cpuThreatStride(this.rules.cpuBlockThreatStride, 3);
    if (attack.kind === 'punch' && this.cpuThreats % blockStride === 0) {
      if (this.block(true, 'red')) {
        this.cpuGuardUntil = this.clock + (this.rules.cpuGuardHoldSeconds ?? 0.45);
        this.cpuDefenseDone = true;
        if (this.rules.cpuStateMachineEnabled) {
          this.cpuAiState = 'guard';
          this.cpuStateUntil = this.cpuGuardUntil;
        }
      }
    } else if (attack.kind === 'uppercut' && this.cpuEvades() && this.cpuCanRetreat()) {
      if (this.jumpBack('red')) {
        this.cpuDefenseDone = true;
        if (this.rules.cpuStateMachineEnabled) {
          this.cpuAiState = 'reset';
          this.cpuStateUntil = this.clock + this.rules.cpuResetWindow;
        }
      }
    } else if (attack.kind === 'punch') {
      this.tryCpuReactiveDash();
    }
  }
  private recoverCPU() {
    if (this.rules.cpuStateMachineEnabled) {
      this.cpuLockedAttackYaw = null;
      this.cpuTelegraph = null;
      if (this.cpuComboQueued) {
        this.cpuComboQueued = false;
        this.cpuComboWindup = true;
        this.cpuAiState = 'hold-range';
        this.cpuStateUntil = this.clock;
        return;
      }
      if (this.cpuCounterQueued || this.cpuWhiffQueued) {
        this.cpuAiState = 'hold-range';
        this.cpuStateUntil = this.clock;
        return;
      }
      this.cpuAiState = 'recover';
      const recoverDur = Math.min(this.rules.cpuRecoveryWindow, this.rules.cpuRecovery);
      this.cpuStateUntil = this.clock + recoverDur;
      this.cpuRecoveryUntil = this.cpuStateUntil;
      return;
    }
    // A short, varied beat leaves counterplay without the old long idle opening.
    const rhythm = [1, 1.4, 0.8][this.cpuAttacks % 3];
    this.cpuAttackAt = this.cpuRecoveryUntil = this.clock + this.rules.cpuRecovery * rhythm;
  }
  private beginCpuTelegraph(
    red: Fighter,
    blue: Fighter,
    allowFeint: boolean,
    windupOverride?: number
  ) {
    if (
      this.rules.cpuRequireFov &&
      (!inCone(red, blue, red.yaw, this.rules.punchCone) ||
        !inCone(blue, red, this.playerViewYaw ?? blue.yaw, this.rules.cpuFovHalfDeg))
    )
      return false;
    this.redLocoCandidate = null;
    this.redLocoCandidateSeconds = 0;
    const useUppercut =
      this.uppercutReady(red) &&
      distance(red, blue) <= this.rules.uppercutReach + this.rules.uppercutLunge + epsilon &&
      this.clock + epsilon >= red.rewardAt + this.rules.cpuRewardReaction;
    const kind: AttackKind = useUppercut ? 'uppercut' : 'punch';
    const hand: 'L' | 'R' = this.random() < 0.5 ? 'L' : 'R';
    const windup =
      kind === 'uppercut'
        ? this.rules.cpuTelegraphUppercutWindow
        : windupOverride !== undefined
          ? Math.max(0.22, windupOverride)
          : this.rules.cpuTelegraphPunchWindow;
    const committedYaw = red.yaw;
    this.cpuLockedAttackYaw = committedYaw;
    if (useUppercut) {
      red.uppercutWindowUntil = Math.max(red.uppercutWindowUntil, this.clock + windup + 0.15);
    }
    this.cpuTelegraph = {
      kind,
      hand,
      until: this.clock + windup,
      committedYaw,
      feinted: allowFeint && kind === 'punch' && this.random() < this.rules.cpuFeintChance,
    };
    // A retreat buffered during BlockExit is not an attack. Leaving it set drops the punch.
    if (this.cpuStyleActive() && red.buffered === 'jump-back') {
      red.buffered = null;
      if (red.mode !== 'hop') red.hop = null;
    }
    this.cpuCloseOnTell = this.cpuChance(this.rules.cpuShellChance) > 0;
    this.cpuAiState = 'telegraph';
    // Readable windup stays on idle. Contact cannot fire until startAttack runs.
    this.setAnimation(red, 'idle', 'IdleAggro', false);
    return true;
  }
  private decideCPU() {
    if (!this.rules.cpuEnabled) return;
    const red = this.fighters.red;
    const blue = this.fighters.blue;

    if (!this.rules.cpuStateMachineEnabled) {
      if (!canFighterAttack(red.mode)) return;
      if (!canFighterBeHit(blue.mode)) return;
      if (
        this.uppercutReady(red) &&
        this.clock + epsilon >= red.rewardAt + this.rules.cpuRewardReaction
      ) {
        if (this.requestAttack('red', 'uppercut')) {
          this.cpuAttacks++;
          this.cpuAttackAt = null;
        }
        return;
      }
      if (red.attack) return;
      if (distance(red, blue) > this.rules.reach + epsilon) return;
      if (
        red.punchReadyAt > this.clock &&
        this.cpuThreats % 4 === 2 &&
        this.clock >= this.cpuReactAt
      ) {
        // A visible pressure response uses the same short counterpunch buffer as a human.
        this.requestAttack('red', 'punch');
        return;
      }
      this.cpuAttackAt ??= Math.max(this.clock + this.rules.cpuFirstDelay, this.cpuRecoveryUntil);
      if (this.clock + epsilon < this.cpuAttackAt) return;
      if (this.cpuEvades() && this.cpuCanRetreat()) return;
      if (this.requestAttack('red', 'punch')) {
        this.cpuAttacks++;
        this.cpuAttackAt = null;
      }
      return;
    }

    // Quest CPU state machine: readable cadence, telegraphs, committed attacks, recovery & resets.
    if (this.phase === 'ending' || this.phase === 'ended' || red.health === 0) {
      this.cpuTelegraph = null;
      this.cpuLockedAttackYaw = null;
      this.cpuAiState = 'defeated';
      return;
    }
    if (red.mode === 'guard-break') {
      this.cpuTelegraph = null;
      this.cpuLockedAttackYaw = null;
      this.cpuAiState = 'stagger';
      return;
    }
    if (['hit', 'launch', 'landing', 'settling'].includes(red.mode)) {
      this.cpuTelegraph = null;
      this.cpuLockedAttackYaw = null;
      this.cpuAiState = 'hit-react';
      return;
    }
    if (red.attack) {
      this.cpuAiState = 'attack';
      return;
    }
    if (this.startQueuedCpuOffense(red, blue)) return;
    if (red.mode === 'guard' || red.mode === 'guard-exit' || red.guardHeld) {
      this.cpuAiState = 'guard';
      return;
    }
    if (!canFighterAttack(red.mode) || !canFighterBeHit(blue.mode)) {
      this.cpuTelegraph = null;
      this.cpuLockedAttackYaw = null;
      this.cpuAiState = 'hold-range';
      return;
    }

    const d = distance(red, blue);
    if (
      this.cpuAiState === 'hit-react' ||
      this.cpuAiState === 'stagger' ||
      this.cpuAiState === 'guard' ||
      this.cpuAiState === 'attack'
    ) {
      this.cpuAiState = 'recover';
      const recoverDur = Math.min(this.rules.cpuRecoveryWindow, this.rules.cpuRecovery);
      this.cpuStateUntil = this.clock + recoverDur * 0.7;
    }

    if (this.cpuAiState === 'telegraph' && this.cpuTelegraph) {
      if (this.clock + epsilon < this.cpuTelegraph.until) return;
      const telegraph = this.cpuTelegraph;
      this.cpuTelegraph = null;
      if (telegraph.feinted) {
        this.cpuLockedAttackYaw = null;
        this.cpuNonAttackStreak += 1;
        if (this.block(true, 'red')) {
          this.cpuGuardUntil = this.clock + (this.rules.cpuGuardHoldSeconds ?? 0.3);
          this.cpuAiState = 'guard';
        } else {
          this.cpuAiState = 'reset';
          this.cpuStateUntil = this.clock + this.rules.cpuResetWindow * 0.7;
        }
        return;
      }
      this.cpuLockedAttackYaw = telegraph.committedYaw;
      if (this.requestAttack('red', telegraph.kind, telegraph.hand)) {
        this.cpuAttacks++;
        this.cpuNonAttackStreak = 0;
        this.cpuAiState = 'attack';
      } else {
        this.cpuLockedAttackYaw = null;
        this.cpuAiState = 'reset';
        this.cpuStateUntil = this.clock + this.rules.cpuResetWindow * 0.7;
      }
      return;
    }

    if (this.cpuAiState === 'recover') {
      if (this.clock + epsilon < this.cpuStateUntil) return;
      this.cpuLockedAttackYaw = null;
      this.cpuStrafeDir = this.random() < 0.5 ? 1 : -1;
      const quickHold = Math.min(this.rules.cpuHoldWindowMin, this.rules.cpuRecovery * 0.35);
      this.cpuAiState = 'hold-range';
      this.cpuStateUntil = this.clock + quickHold;
      this.sampleCpuWalkScale();
      return;
    }

    if (this.cpuAiState === 'reset') {
      if (this.clock + epsilon < this.cpuStateUntil) return;
      this.cpuAiState =
        d <= this.rules.cpuPreferredRange + this.rules.cpuHoldRangeTolerance
          ? 'hold-range'
          : 'approach';
      if (this.cpuAiState === 'hold-range') {
        this.cpuStateUntil = this.clock + this.rules.cpuHoldWindowMin * 0.5;
      }
      this.sampleCpuWalkScale();
      return;
    }

    if (this.cpuAiState === 'approach') {
      if (this.clock + epsilon < this.cpuStateUntil) return;
      if (d <= this.rules.cpuPreferredRange + this.rules.cpuHoldRangeTolerance) {
        if (
          this.cpuAttacks === 0 &&
          this.cpuStyleMayTelegraph(d) &&
          this.beginCpuTelegraph(red, blue, false)
        ) {
          return;
        }
        const span = Math.max(0, this.rules.cpuHoldWindowMax - this.rules.cpuHoldWindowMin);
        this.cpuAiState = 'hold-range';
        this.cpuStateUntil = this.clock + this.rules.cpuHoldWindowMin + this.random() * span;
        this.sampleCpuWalkScale();
      }
      return;
    }

    // hold-range: wait out tactical pause then pick telegraph / retreat / guard / reposition.
    if (this.clock + epsilon < this.cpuStateUntil) return;
    if (d > this.rules.cpuPreferredRange + this.rules.cpuHoldRangeTolerance) {
      this.cpuAiState = 'approach';
      this.sampleCpuWalkScale();
      return;
    }
    const allowVariety = this.cpuAttacks >= 2 && this.cpuNonAttackStreak === 0;
    if (allowVariety) {
      const roll = this.random();
      if (roll < this.rules.cpuRetreatChance) {
        this.cpuNonAttackStreak += 1;
        const dashChance = this.rules.cpuDashOnRetreat ?? 0;
        if (dashChance > 0 && this.random() < dashChance && this.tryCpuStrafeDash()) {
          this.cpuAiState = 'reset';
          this.cpuStateUntil = this.clock + this.rules.cpuResetWindow;
          return;
        }
        if (this.cpuCanRetreat() && this.jumpBack('red')) {
          this.cpuAiState = 'reset';
          this.cpuStateUntil = this.clock + this.rules.cpuResetWindow;
          return;
        }
        this.cpuAiState = 'reset';
        this.cpuStateUntil = this.clock + this.rules.cpuResetWindow;
        return;
      }
      if (roll < this.rules.cpuRetreatChance + this.rules.cpuGuardChance * 0.5) {
        this.cpuNonAttackStreak += 1;
        if (this.block(true, 'red')) {
          this.cpuGuardUntil = this.clock + (this.rules.cpuGuardHoldSeconds ?? 0.35);
          this.cpuAiState = 'guard';
          return;
        }
      }
      if (
        roll <
        this.rules.cpuRetreatChance +
          this.rules.cpuGuardChance * 0.5 +
          this.rules.cpuPauseChance * 0.5
      ) {
        this.cpuNonAttackStreak += 1;
        this.cpuStrafeDir = -this.cpuStrafeDir;
        this.cpuStateUntil = this.clock + this.rules.cpuHoldWindowMin;
        return;
      }
    }

    if (!this.cpuStyleMayTelegraph(d)) return;
    this.beginCpuTelegraph(red, blue, allowVariety);
  }
  private endRound(hits: { defender: FighterId; kind: AttackKind }[]) {
    if (this.finisherRemaining > 0) {
      this.finisherRemaining = 0;
      this.rules = { ...this.rules, cpuEnabled: this.finisherCpuEnabled };
    }
    this.outcome =
      this.fighters.blue.health === 0 ? (this.fighters.red.health === 0 ? 'draw' : 'red') : 'blue';
    this.knockoutAttackKind =
      hits.find((hit) => hit.defender === (this.outcome === 'blue' ? 'red' : 'blue'))?.kind ?? null;
    this.phase = 'ending';
    this.victoryPlays = 0;
    this.fullVictory = true;
    this.koHold = 0;
    this.celebration = 0;
    this.clearInput();
    for (const id of ids) {
      const fighter = this.fighters[id];
      if (fighter.attack) this.finalizeAttackMiss(id, fighter.attack);
      fighter.attack = null;
      this.clearReward(fighter);
      fighter.guardHeld = false;
      fighter.guardState = 'off';
      if (fighter.mode === 'launch' || fighter.mode === 'settling') continue;
      if (hits.some((hit) => hit.defender === id && hit.kind === 'uppercut'))
        this.setAnimation(fighter, 'launch', 'HitFront', true);
      else if (fighter.health > 0) this.setAnimation(fighter, 'idle', 'IdleAggro', true);
      else this.setAnimation(fighter, 'defeat', 'Defeat', true);
    }
  }
  private tickEnding(dt: number) {
    for (const id of ids) {
      const fighter = this.fighters[id];
      fighter.elapsed += dt;
      if (fighter.mode === 'launch') {
        this.advanceLaunch(fighter, true);
      } else if (fighter.mode === 'settling') {
        this.advanceSettling(fighter, true);
      } else if (fighter.mode === 'defeat' && fighter.elapsed + epsilon >= clipDuration('Defeat')) {
        this.setAnimation(fighter, 'defeated', 'DefeatedLoop', true);
      } else if (
        fighter.mode === 'victory' &&
        fighter.elapsed + epsilon >= clipDuration(fighter.clip)
      ) {
        if (
          fighter.clip === 'Victory' &&
          this.victoryPlays < (this.fullVictory ? this.rules.victoryRepeats : 1)
        ) {
          this.victoryPlays++;
          this.setAnimation(fighter, 'victory', 'Victory', true);
        } else if (
          fighter.clip === 'Victory' &&
          this.fullVictory &&
          this.rules.victoryFinisher !== false
        ) {
          this.setAnimation(fighter, 'victory', 'VictoryUppercut', true);
        } else this.setAnimation(fighter, 'idle', 'IdleAggro');
      }
    }
    if (this.outcome && this.outcome !== 'draw' && this.victoryPlays === 0) {
      const winner = this.fighters[this.outcome];
      const loser = this.fighters[this.outcome === 'blue' ? 'red' : 'blue'];
      if (winner.mode === 'idle' && loser.mode === 'defeated') {
        if (this.rules.hiddenVictor === this.outcome) {
          // The first-person winner's celebration is invisible: hold on the KO, then end.
          this.koHold += dt;
          if (this.koHold + epsilon < (this.rules.koHoldSeconds ?? 0)) return;
          this.victoryPlays = -1;
        } else {
          this.victoryPlays = 1;
          this.setAnimation(winner, 'victory', 'Victory', true);
        }
      }
    }
    const reveal = this.rules.victoryRevealSeconds;
    if (reveal !== undefined && this.outcome && this.outcome !== 'draw' && this.victoryPlays > 0) {
      const winner = this.fighters[this.outcome];
      const loser = this.fighters[this.outcome === 'blue' ? 'red' : 'blue'];
      if (winner.mode === 'victory') this.celebration += dt;
      if (loser.mode === 'defeated' && this.celebration + epsilon >= reveal) {
        this.phase = 'ended';
        return;
      }
    }
    if (ids.every((id) => ['idle', 'defeated'].includes(this.fighters[id].mode)))
      this.phase = 'ended';
  }
  private publish() {
    const capable = this.prerequisites();
    const message =
      this.error ??
      (!this.landscape
        ? 'Rotate to landscape to place the arena.'
        : !this.attached
          ? 'AR paused. Return to place the arena again.'
          : !this.virtualReady &&
              (!this.tracking || this.stableTime + epsilon < this.rules.stableTracking)
            ? 'Move slowly in a well-lit space until tracking is stable.'
            : !this.virtualReady && !this.placed
              ? 'Tap a highlighted table or floor to place the arena.'
              : this.assets.size < 3
                ? `Loading arena and fighters (${this.assets.size}/3).`
                : this.phase === 'paused'
                  ? 'Fight paused. Press Resume when ready.'
                  : this.phase === 'setup'
                    ? this.preview
                      ? `Testing ${this.preview.fighter === 'blue' ? 'Blue' : 'Red'}: ${this.preview.clip}`
                      : 'Choose your side and view, then press Ready.'
                    : this.outcome && this.phase === 'ended'
                      ? this.outcome === 'draw'
                        ? 'Draw — double knockout.'
                        : this.outcome === 'blue'
                          ? 'You won!'
                          : 'Red Mike won. Try a rematch.'
                      : 'Hold Block, Advance, Left or Right. Tap Jump Back, Punch or Uppercut.');
    const view = (fighter: Fighter): FighterView => ({
      health: fighter.health,
      mode: fighter.mode,
      clip: fighter.clip,
      animationId: fighter.animationId,
      punchProgress: fighter.punchProgress,
      uppercutReady: this.uppercutReady(fighter),
      uppercutWindowRemaining: this.uppercutReady(fighter)
        ? Math.ceil(Math.max(0, fighter.uppercutWindowUntil - this.clock - epsilon) * 100) / 100
        : 0,
      motionElapsed: ['launch', 'landing', 'hop', 'settling'].includes(fighter.mode)
        ? fighter.elapsed
        : 0,
      impact: fighter.impact,
      guardStamina: Math.round(fighter.guardStamina * 10) / 10,
      staminaExhausted: fighter.staminaExhausted,
      guardState: fighter.guardState,
      guardHeld: fighter.guardHeld,
      pendingBlock: fighter.guardHeld && fighter.mode !== 'guard',
      counterpunchBuffered: fighter.counterpunchBuffered,
      defenseLockRemaining:
        Math.ceil(Math.max(0, fighter.staggerUntil - this.clock - epsilon) * 100) / 100,
      punchRecoveryRemaining:
        Math.ceil(Math.max(0, fighter.punchReadyAt - this.clock - epsilon) * 100) / 100,
      punchRestRemaining:
        Math.ceil(Math.max(0, fighter.punchRestUntil - this.clock - epsilon) * 100) / 100,
      canPunch: capable && this.phase === 'fighting' && this.canAcceptAttack(fighter, 'punch'),
      canUppercut:
        capable && this.phase === 'fighting' && this.canAcceptAttack(fighter, 'uppercut'),
      guardRecoveryRemaining: Math.ceil(fighter.guardRecoveryRemaining * 100) / 100,
      canBlock:
        capable && this.phase === 'fighting' && (this.canAcceptBlock(fighter) || fighter.guardHeld),
      canJumpBack:
        capable &&
        this.phase === 'fighting' &&
        this.canHop(fighter) &&
        pathTravel(
          fighter,
          { x: -forward(fighter.yaw).x, z: -forward(fighter.yaw).z },
          this.rules.hopTravel,
          this.rules.boundary,
          this.fighters[fighter === this.fighters.blue ? 'red' : 'blue'],
          this.rules.separation
        ) +
          epsilon >=
          this.rules.hopMinimum,
      motionInitialLift: fighter.motionInitialLift,
    });
    const snapshot: ArenaSnapshot = {
      sessionToken: this.attached ? this.token : null,
      roundId: this.roundId,
      phase: this.phase,
      blue: view(this.fighters.blue),
      red: view(this.fighters.red),
      assetsLoaded: this.assets.size,
      placementVersion: this.placementVersion,
      placed: this.placed,
      canReady: capable && this.phase === 'setup' && !this.preview,
      canResume: capable && this.phase === 'paused',
      canRematch: capable && this.phase === 'ended',
      canAttack:
        capable &&
        this.phase === 'fighting' &&
        (this.canAcceptAttack(this.fighters.blue, 'punch') ||
          this.canAcceptAttack(this.fighters.blue, 'uppercut')),
      animationsRunning: capable && this.phase !== 'paused',
      impactPauseRemaining: this.impactPauseRemaining,
      message,
      error: this.error,
      outcome: this.outcome,
      arenaYaw: this.arenaYaw,
      blueStartsLeft: this.blueStartsLeft,
      preview: this.preview ? { fighter: this.preview.fighter, clip: this.preview.clip } : null,
      fps: this.fps,
      frameSamples: this.frameSamples - (this.frameSamples % 60),
    };
    const key = JSON.stringify(snapshot);
    if (key === this.snapshotKey) return;
    this.snapshotKey = key;
    this.snapshot = snapshot;
    this.listeners.forEach((listener) => listener());
  }
}
