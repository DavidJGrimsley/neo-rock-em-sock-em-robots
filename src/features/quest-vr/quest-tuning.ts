// Centralized tuning and runtime settings for Quest VR motion combat.
//
// Design tradeoffs vs default Phone AR (`ARENA_RULES` in arena-controller.ts):
// - Phone AR defaults remain untouched (`ARENA_RULES`) for 2D/AR & multiplayer parity.
// - Quest VR overrides hit reaction durations, poise/anti-stunlock, readable CPU
//   telegraph/recovery state machine, slower CPU pursuit speed, spatial dodge
//   counterplay windows, head-locked top-of-view HUD comfort geometry, turning,
//   audio gain staging, OpenXR haptics, and peripheral damage tint.

import type { QuestCombatFeedbackEventKind } from './quest-combat-feedback.ts';

export type QuestTurnMode = 'snap' | 'smooth';
export type QuestMovementMode = 'view-relative' | 'opponent-relative';
export type QuestMatchRounds = 1 | 3 | 5;
export type QuestCpuDifficulty = 'easy' | 'normal' | 'hard';

export interface QuestMovementPreference {
  read(): unknown;
  write(mode: QuestMovementMode): void;
  readRounds?(): unknown;
  writeRounds?(rounds: QuestMatchRounds): void;
  readFightIndicators?(): unknown;
  writeFightIndicators?(enabled: boolean): void;
  readCpuDifficulty?(): unknown;
  writeCpuDifficulty?(difficulty: QuestCpuDifficulty): void;
  readTutorialSeen?(): unknown;
  writeTutorialSeen?(seen: boolean): void;
}

export function normalizeQuestMovementMode(value: unknown): QuestMovementMode {
  return value === 'opponent-relative' ? value : 'view-relative';
}

export function normalizeQuestMatchRounds(value: unknown): QuestMatchRounds {
  if (value === 1 || value === 3 || value === 5) return value;
  if (value === '1' || value === '3' || value === '5') return Number(value) as QuestMatchRounds;
  return 3;
}

export function normalizeQuestFightIndicators(value: unknown): boolean {
  return value === true || value === 'true' || value === 1 || value === '1';
}

export function normalizeQuestCpuDifficulty(value: unknown): QuestCpuDifficulty {
  return value === 'normal' || value === 'hard' ? value : 'easy';
}

export interface QuestUserSettings {
  movementMode: QuestMovementMode;
  turnMode: QuestTurnMode;
  snapTurnAngleDeg: number;
  smoothTurnDegPerSec: number;
  damageTintEnabled: boolean;
  audioEnabled: boolean;
  musicVolume: number;
  sfxVolume: number;
  rounds: QuestMatchRounds;
  fightIndicatorsEnabled: boolean;
  cpuDifficulty: QuestCpuDifficulty;
}

export const DEFAULT_QUEST_SETTINGS: QuestUserSettings = {
  movementMode: 'view-relative',
  turnMode: 'smooth',
  snapTurnAngleDeg: 30,
  smoothTurnDegPerSec: 120,
  damageTintEnabled: true,
  audioEnabled: true,
  musicVolume: 0.32,
  sfxVolume: 0.95,
  rounds: 3,
  fightIndicatorsEnabled: false,
  cpuDifficulty: 'easy',
};

export interface QuestCpuRuleOverlay {
  cpuMaxSpeedRatio: number;
  cpuWalkSlowRatio: number;
  cpuWalkFastRatio: number;
  cpuWalkSlowChance: number;
  cpuTelegraphPunchWindow: number;
  cpuTelegraphUppercutWindow: number;
  cpuRecoveryWindow: number;
  cpuRecovery: number;
  cpuResetWindow: number;
  cpuFirstDelay: number;
  cpuGuardHoldSeconds: number;
  cpuGuardChance: number;
  cpuRetreatChance: number;
  cpuPauseChance: number;
  cpuFeintChance: number;
  cpuBlockThreatStride: number;
  cpuEvadeThreatStride: number;
  cpuGuardReaction: number;
  cpuReaction: number;
  cpuHoldWindowMin: number;
  cpuHoldWindowMax: number;
  cpuDashOnRetreat: number;
  cpuReactiveDashChance: number;
  // Present only on Normal and Hard. Absent fields keep Easy on the old reactive path.
  cpuShellChance?: number;
  cpuShellSeconds?: number;
  cpuShellStaminaFloor?: number;
  cpuCoverChance?: number;
  cpuCounterChance?: number;
  cpuCounterWindow?: number;
  cpuCounterAfterBlocks?: number;
  cpuComboChance?: number;
  cpuComboMax?: number;
  cpuComboWindow?: number;
  cpuSidestepChance?: number;
  cpuWhiffPunishChance?: number;
  cpuStunChainMax?: number;
  cpuArmorCounter?: boolean;
}

// Three explicit presets. A tier above Hard would need a block on every threat
// or a punch tell under the readable 0.42s windup, which is the unwinnable case.
// Tutorial turns the CPU off, so it is a different mode, not a fourth preset.
const QUEST_CPU_OVERLAYS: Record<QuestCpuDifficulty, QuestCpuRuleOverlay> = {
  easy: {
    cpuMaxSpeedRatio: 0.78,
    cpuWalkSlowRatio: 0.78,
    cpuWalkFastRatio: 0.78,
    cpuWalkSlowChance: 1,
    cpuTelegraphPunchWindow: 0.48,
    cpuTelegraphUppercutWindow: 0.7,
    cpuRecoveryWindow: 0.68,
    cpuRecovery: 0.68,
    cpuResetWindow: 0.42,
    cpuFirstDelay: 1.05,
    cpuGuardHoldSeconds: 0.65,
    cpuGuardChance: 0.18,
    cpuRetreatChance: 0.18,
    cpuPauseChance: 0.28,
    cpuFeintChance: 0.08,
    cpuBlockThreatStride: 4,
    cpuEvadeThreatStride: 5,
    cpuGuardReaction: 0.22,
    cpuReaction: 0.36,
    cpuHoldWindowMin: 0.28,
    cpuHoldWindowMax: 0.5,
    cpuDashOnRetreat: 0,
    cpuReactiveDashChance: 0,
  },
  normal: {
    cpuMaxSpeedRatio: 0.78,
    cpuWalkSlowRatio: 0.78,
    cpuWalkFastRatio: 0.88,
    cpuWalkSlowChance: 0.35,
    cpuTelegraphPunchWindow: 0.42,
    cpuTelegraphUppercutWindow: 0.62,
    cpuRecoveryWindow: 0.4,
    cpuRecovery: 0.4,
    cpuResetWindow: 0.28,
    cpuFirstDelay: 0.7,
    cpuGuardHoldSeconds: 1.15,
    cpuGuardChance: 0.42,
    cpuRetreatChance: 0.16,
    cpuPauseChance: 0.1,
    cpuFeintChance: 0.1,
    cpuBlockThreatStride: 3,
    cpuEvadeThreatStride: 3,
    cpuGuardReaction: 0.18,
    cpuReaction: 0.32,
    cpuHoldWindowMin: 0.16,
    cpuHoldWindowMax: 0.3,
    cpuDashOnRetreat: 0,
    cpuReactiveDashChance: 0,
    cpuShellChance: 1,
    cpuShellSeconds: 2.1,
    cpuShellStaminaFloor: 40,
    cpuCoverChance: 0.7,
    cpuCounterChance: 0.85,
    cpuCounterAfterBlocks: 2,
    cpuCounterWindow: 0.22,
    cpuComboChance: 0.4,
    cpuComboMax: 2,
    cpuComboWindow: 0.22,
    cpuSidestepChance: 0.45,
    cpuWhiffPunishChance: 0.6,
    cpuStunChainMax: 3,
    cpuArmorCounter: true,
  },
  hard: {
    cpuMaxSpeedRatio: 0.96,
    cpuWalkSlowRatio: 0.96,
    cpuWalkFastRatio: 0.96,
    cpuWalkSlowChance: 0,
    cpuTelegraphPunchWindow: 0.42,
    cpuTelegraphUppercutWindow: 0.62,
    cpuRecoveryWindow: 0.34,
    cpuRecovery: 0.34,
    cpuResetWindow: 0.24,
    cpuFirstDelay: 0.55,
    cpuGuardHoldSeconds: 1.35,
    cpuGuardChance: 0.55,
    cpuRetreatChance: 0.2,
    cpuPauseChance: 0.06,
    cpuFeintChance: 0.08,
    cpuBlockThreatStride: 2,
    cpuEvadeThreatStride: 2,
    cpuGuardReaction: 0.16,
    cpuReaction: 0.28,
    cpuHoldWindowMin: 0.12,
    cpuHoldWindowMax: 0.2,
    cpuDashOnRetreat: 0.55,
    cpuReactiveDashChance: 0.35,
    cpuShellChance: 1,
    cpuShellSeconds: 2.6,
    cpuShellStaminaFloor: 35,
    cpuCoverChance: 0.9,
    cpuCounterChance: 1,
    cpuCounterAfterBlocks: 3,
    cpuCounterWindow: 0.22,
    cpuComboChance: 0.75,
    cpuComboMax: 3,
    cpuComboWindow: 0.22,
    cpuSidestepChance: 0.8,
    cpuWhiffPunishChance: 0.85,
    cpuStunChainMax: 2,
    cpuArmorCounter: true,
  },
};

export function questCpuRuleOverlay(value: unknown): QuestCpuRuleOverlay {
  return QUEST_CPU_OVERLAYS[normalizeQuestCpuDifficulty(value)];
}

export const QUEST_TUNING = {
  // Pause & left controller Menu button edge debouncing.
  pause: {
    debounceMs: 120,
  },

  // Right thumbstick turning: pivots calibration around live head XZ without
  // mutating physical head tracking or introducing forced camera motion.
  turn: {
    deadzone: 0.25,
    snapEngageThreshold: 0.72,
    snapReleaseThreshold: 0.35,
    minSnapDeg: 15,
    maxSnapDeg: 45,
  },

  // Top-of-view HUD in XR_REFERENCE_SPACE_TYPE_VIEW (raised, 16 deg pitch at 1.80 m).
  hud: {
    position: [0, 0.56, -1.8] as const,
    pitchDeg: 16,
    widthM: 1.44,
    heightM: 0.234,
  },

  // Unified Quest stamina: equal block/dash cost, delayed recharge, lockout until 100%.
  stamina: { blockAndDashCost: 30, regenDelaySeconds: 3.0, regenPerSecond: 35 },

  // A-button dash: one press stays live this long (capture clock) so a stick that lands a frame
  // late, or a dash/guard-exit that ends just after the press, still dashes. One press, one dash.
  dash: { pressWindowMs: 150 },

  // Phase 1: Distinguishable hit reactions, poise bar, and anti-stunlock protection.
  hitReactions: {
    lightDuration: 0.34, // 0.25-0.40s readable light recoil
    mediumDuration: 0.56, // 0.45-0.70s medium hit / combo recoil
    heavyStaggerDuration: 0.92, // 0.80-1.20s heavy stagger on poise break / uppercut
    guardBreakStaggerDuration: 0.85, // 0.75-1.10s exposed stagger after guard break
    counterpunchRecovery: 0.42,
    poiseMax: 100,
    poisePunchDamage: 34,
    poiseUppercutDamage: 70,
    poiseRecoveryPerSec: 28,
    poiseRecoveryDelay: 0.85,
    antiStunlockWindow: 1.8,
    antiStunlockMaxChain: 4,
    antiStunlockHyperArmor: 1.1,
    recoilTravel: 0.018,
  },

  // Phase 2 & 3: CPU rhythm state machine, readable telegraphs, spacing & dodge rewards.
  cpu: {
    firstDelay: 0.85,
    maxSpeedRatio: 0.78, // slower than player + dash so wearer can disengage/reposition
    preferredRange: 0.096,
    minimumRange: 0.09,
    holdRangeTolerance: 0.006,
    holdWindowMin: 0.22,
    holdWindowMax: 0.42,
    guardHoldSeconds: 0.8,
    telegraphPunchWindow: 0.42, // readable 0.42s punch windup before swing commits
    telegraphUppercutWindow: 0.62, // readable 0.62s uppercut windup
    recoveryWindow: 0.55, // post-swing opening window
    resetWindow: 0.35, // post-exchange reset before re-engaging
    retreatChance: 0.25,
    guardChance: 0.28,
    pauseChance: 0.2,
    feintChance: 0.12,
    requireFov: true,
    fovHalfDeg: 68,
    turnDegPerSec: 180,
    uppercutWindow: 2,
    reaction: 0.32,
    guardReaction: 0.18,
    rewardReaction: 0.28,
  },

  // Phase 3: Spatial evasion counterattack window.
  dodge: {
    counterWindow: 0.85,
    counterDamageMultiplier: 1.35,
  },

  // Phase 4: Quest audio SFX differentiation using bundled audio clips.
  audio: {
    minEventCooldownMs: 45,
    volumeLevels: [0, 0.25, 0.5, 0.75, 1],
  },

  // Phase 5: Differentiated OpenXR haptics (clamped by native bridge 10..500ms, 0.05..1.0).
  haptics: {
    PLAYER_LANDED_HIT: { hand: 'attacker' as const, intensity: 0.72, durationMs: 65 },
    PLAYER_UPPERCUT_HIT: { hand: 'attacker' as const, intensity: 1.0, durationMs: 120 },
    PLAYER_HIT_BLOCKED: { hand: 'attacker' as const, intensity: 0.36, durationMs: 38 },
    PLAYER_RECEIVED_HIT: { hand: 'both' as const, intensity: 0.62, durationMs: 75 },
    PLAYER_RECEIVED_HEAVY: { hand: 'both' as const, intensity: 0.96, durationMs: 145 },
    PLAYER_SUCCESSFUL_BLOCK: { hand: 'both' as const, intensity: 0.55, durationMs: 55 },
    SUCCESSFUL_DODGE: { hand: 'both' as const, intensity: 0.28, durationMs: 32 },
    GUARD_BREAK: { hand: 'contextual' as const, intensity: 0.95, durationMs: 135 },
    HEAVY_STAGGER: { hand: 'contextual' as const, intensity: 0.92, durationMs: 125 },
  },

  // Phase 6: VR-safe peripheral edge vignette (never obstructs center FOV or moves camera).
  damageVignette: {
    ordinaryOpacity: 0.72,
    heavyOpacity: 0.9,
    guardBreakOpacity: 0.54,
    riseDurationMs: 35,
    holdDurationMs: 260,
    heavyHoldDurationMs: 420,
    fadeDurationMs: 500,
    heavyFadeDurationMs: 600,
  },
} as const;

export function questHapticPatternForFeedback(
  kind: QuestCombatFeedbackEventKind,
  attackerHand: 'L' | 'R' | null | undefined,
  defender: 'blue' | 'red' = 'red',
  heavy = false
): { hand: 'left' | 'right' | 'both'; intensity: number; durationMs: number } | null {
  const contextualHand =
    defender === 'blue'
      ? 'both'
      : attackerHand === 'L'
        ? 'left'
        : attackerHand === 'R'
          ? 'right'
          : 'both';
  switch (kind) {
    case 'PLAYER_LANDED_HIT': {
      const cfg = heavy
        ? QUEST_TUNING.haptics.PLAYER_UPPERCUT_HIT
        : QUEST_TUNING.haptics.PLAYER_LANDED_HIT;
      return {
        hand: attackerHand === 'L' ? 'left' : attackerHand === 'R' ? 'right' : 'both',
        intensity: cfg.intensity,
        durationMs: cfg.durationMs,
      };
    }
    case 'PLAYER_HIT_BLOCKED': {
      const cfg = QUEST_TUNING.haptics.PLAYER_HIT_BLOCKED;
      return {
        hand: attackerHand === 'L' ? 'left' : attackerHand === 'R' ? 'right' : 'both',
        intensity: cfg.intensity,
        durationMs: cfg.durationMs,
      };
    }
    case 'PLAYER_RECEIVED_HIT': {
      const cfg = heavy
        ? QUEST_TUNING.haptics.PLAYER_RECEIVED_HEAVY
        : QUEST_TUNING.haptics.PLAYER_RECEIVED_HIT;
      return { hand: 'both', intensity: cfg.intensity, durationMs: cfg.durationMs };
    }
    case 'PLAYER_SUCCESSFUL_BLOCK': {
      const cfg = QUEST_TUNING.haptics.PLAYER_SUCCESSFUL_BLOCK;
      return { hand: 'both', intensity: cfg.intensity, durationMs: cfg.durationMs };
    }
    case 'SUCCESSFUL_DODGE': {
      const cfg = QUEST_TUNING.haptics.SUCCESSFUL_DODGE;
      return { hand: 'both', intensity: cfg.intensity, durationMs: cfg.durationMs };
    }
    case 'GUARD_BREAK': {
      const cfg = QUEST_TUNING.haptics.GUARD_BREAK;
      return {
        hand: contextualHand,
        intensity: cfg.intensity,
        durationMs: cfg.durationMs,
      };
    }
    case 'HEAVY_STAGGER': {
      const cfg = QUEST_TUNING.haptics.HEAVY_STAGGER;
      return {
        hand: contextualHand,
        intensity: cfg.intensity,
        durationMs: cfg.durationMs,
      };
    }
  }
}
