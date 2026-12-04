import type { ArenaController, FighterId } from '../arena-fighter/arena-controller.ts';
import type { ArenaMatch } from '../arena-fighter/arena-match.ts';
import type { QuestCombatFeedbackEvent } from './quest-combat-feedback.ts';

export type QuestTutorialStepId =
  | 'orientation'
  | 'move-in-range'
  | 'dash'
  | 'punch-combo'
  | 'uppercut'
  | 'block'
  | 'dodge'
  | 'sparring';

export interface QuestTutorialHudState {
  step: QuestTutorialStepId;
  stepIndex: number;
  stepLabel: string;
  prompt: string | null;
  completedSteps: number;
  sparringActive: boolean;
  punchComboCount: number;
}

export interface QuestTutorialStepTransition {
  completedStep: QuestTutorialStepId;
  completedStepNumber: number;
  nextStep: QuestTutorialStepId;
  hudMessage: string;
}

export interface QuestTutorialStepContext {
  match: ArenaMatch;
  dtSeconds: number;
  locomotionMagnitude: number;
  isDashing: boolean;
}

type TutorialRoundMethods = ArenaController & {
  setCpuEnabled?: (enabled: boolean) => void;
  setTutorialFloorHealth?: (minHealth: number) => void;
  resetFightersForSparring?: () => void;
  grantUppercutOpening?: (id: FighterId, durationSeconds: number) => void;
};

type TutorialRoundInternals = {
  rules?: {
    cpuEnabled?: boolean;
    health?: number;
    guardCapacity?: number;
    poiseMax?: number;
    punchStringLength?: number;
    spawn?: number;
    cpuFirstDelay?: number;
    cpuRecovery?: number;
    cpuRecoveryWindow?: number;
    cpuGuardChance?: number;
    cpuRetreatChance?: number;
    punchDamage?: number;
    uppercutDamage?: number;
  };
  clock?: number;
  blueStartsLeft?: boolean;
  cpuAttackAt?: number | null;
  cpuTelegraph?: unknown;
  cpuLockedAttackYaw?: number | null;
  cpuAiState?: string;
  resetCpuStateMachine?: () => void;
  clearHeldMovement?: () => void;
  publish?: () => void;
  fighters?: Record<
    FighterId,
    {
      health: number;
      x: number;
      z: number;
      yaw: number;
      lift: number;
      mode: string;
      clip: string;
      elapsed: number;
      punchProgress: number;
      uppercutIndex: number;
      attack: unknown;
      buffered: unknown;
      bufferedHand: unknown;
      counterpunchBuffered: boolean;
      counterpunchUntil: number;
      staggerUntil: number;
      punchReadyAt: number;
      punchRestUntil: number;
      uppercutWindowUntil: number;
      rewardAt: number;
      impact: unknown;
      poise: number;
      poiseRecoveryAt: number;
      hyperArmorUntil: number;
      stunChainCount: number;
      stunWindowResetAt: number;
      dodgeCounterUntil: number;
      lightHitReaction: boolean;
      guardStamina: number;
      guardState: string;
      guardHeld: boolean;
      guardNeedsRelease: boolean;
      guardElapsed: number;
      guardRecoveryRemaining: number;
      guardRegenAt: number;
      hopReadyAt: number;
      hop: unknown;
      dashReadyAt: number;
      dash: unknown;
      evadingPose: boolean;
      evadeOutOfBounds: boolean;
      evadeArmed: boolean;
      evadeUntil: number;
      evadeCooldownUntil: number;
      evadeHits: unknown[];
      motionInitialLift: number;
    }
  >;
};

const STEP_LABELS: Record<QuestTutorialStepId, string> = {
  orientation: 'TUTORIAL 1/7',
  'move-in-range': 'TUTORIAL 2/7',
  dash: 'TUTORIAL 3/7',
  'punch-combo': 'TUTORIAL 4/7',
  uppercut: 'TUTORIAL 5/7',
  block: 'TUTORIAL 6/7',
  dodge: 'TUTORIAL 7/7',
  sparring: 'DEFEAT YOUR OPPONENT',
};

const STEP_INDEX: Record<QuestTutorialStepId, number> = {
  orientation: 0,
  'move-in-range': 1,
  dash: 2,
  'punch-combo': 3,
  uppercut: 4,
  block: 5,
  dodge: 6,
  sparring: 7,
};

const TUTORIAL_FLOOR_HEALTH = 40;
const MOVE_IN_RANGE_REQUIRED_S = 0.25;
const MOVE_IN_RANGE_STICK_THRESHOLD = 0.2;
const SCRIPTED_INITIAL_DELAY_S = 0.35;
const BLOCK_DRILL_PUNCH_INTERVAL_S = 1.8;
const DODGE_DRILL_PUNCH_INTERVAL_S = 1.9;
const SPARRING_PROMPT_DURATION_S = 4.0;
const ORIENTATION_HOLD_S = 3.5;
const UPPERCUT_GRANT_DURATION_S = 8.0;

function applyEasySparringCpu(match: ArenaMatch) {
  const internal = match.round as unknown as TutorialRoundInternals;
  const rules = internal.rules;
  if (!rules) return;
  rules.cpuFirstDelay = 1.4;
  rules.cpuRecovery = 2.2;
  rules.cpuRecoveryWindow = 2.2;
  rules.cpuGuardChance = 0.2;
  rules.cpuRetreatChance = 0.2;
  rules.punchDamage = 6;
  rules.uppercutDamage = 10;
}

function applyCpuEnabled(match: ArenaMatch, enabled: boolean) {
  const round = match.round as TutorialRoundMethods;
  if (typeof round.setCpuEnabled === 'function') {
    round.setCpuEnabled(enabled);
    return;
  }
  const internal = round as unknown as TutorialRoundInternals;
  if (internal.rules) internal.rules.cpuEnabled = enabled;
  if (!enabled) {
    internal.cpuTelegraph = null;
    internal.cpuLockedAttackYaw = null;
    internal.cpuAttackAt = null;
  } else {
    internal.resetCpuStateMachine?.();
  }
}

function applyFloorHealth(match: ArenaMatch, minHealth: number) {
  const round = match.round as TutorialRoundMethods;
  if (typeof round.setTutorialFloorHealth === 'function') {
    round.setTutorialFloorHealth(minHealth);
    return;
  }
  if (minHealth <= 0) return;
  const internal = round as unknown as TutorialRoundInternals;
  if (!internal.fighters) return;
  for (const id of ['blue', 'red'] as const) {
    if (internal.fighters[id].health < minHealth) {
      internal.fighters[id].health = minHealth;
    }
  }
}

function grantUppercutOpeningSafe(match: ArenaMatch, id: FighterId, durationSeconds: number) {
  const round = match.round as TutorialRoundMethods;
  if (typeof round.grantUppercutOpening === 'function') {
    round.grantUppercutOpening(id, durationSeconds);
    return;
  }
  const internal = round as unknown as TutorialRoundInternals;
  const fighter = internal.fighters?.[id];
  if (!fighter || typeof internal.clock !== 'number') return;
  fighter.punchProgress = internal.rules?.punchStringLength ?? 3;
  fighter.uppercutWindowUntil = internal.clock + durationSeconds;
  fighter.punchRestUntil = 0;
  internal.publish?.();
}

function resetFightersForSparringSafe(match: ArenaMatch) {
  const round = match.round as TutorialRoundMethods;
  if (typeof round.resetFightersForSparring === 'function') {
    round.resetFightersForSparring();
    return;
  }
  const internal = round as unknown as TutorialRoundInternals;
  if (!internal.fighters) return;
  const rules = internal.rules ?? {};
  const maxHealth = rules.health ?? 100;
  const maxStamina = rules.guardCapacity ?? 100;
  const maxPoise = rules.poiseMax ?? 100;
  const spawn = rules.spawn ?? 0.095;
  const side = internal.blueStartsLeft === false ? 1 : -1;
  internal.clearHeldMovement?.();
  (['blue', 'red'] as const).forEach((id) => {
    const f = internal.fighters![id];
    const x = id === 'blue' ? side * spawn : -side * spawn;
    f.health = maxHealth;
    f.x = x;
    f.z = 0;
    f.yaw = x < 0 ? 90 : -90;
    f.lift = 0;
    f.mode = 'idle';
    f.clip = 'IdleAggro';
    f.elapsed = 0;
    f.punchProgress = 0;
    f.uppercutIndex = 0;
    f.attack = null;
    f.buffered = null;
    f.bufferedHand = null;
    f.counterpunchBuffered = false;
    f.counterpunchUntil = 0;
    f.staggerUntil = 0;
    f.punchReadyAt = 0;
    f.punchRestUntil = 0;
    f.uppercutWindowUntil = 0;
    f.rewardAt = 0;
    f.impact = null;
    f.poise = maxPoise;
    f.poiseRecoveryAt = 0;
    f.hyperArmorUntil = 0;
    f.stunChainCount = 0;
    f.stunWindowResetAt = 0;
    f.dodgeCounterUntil = 0;
    f.lightHitReaction = false;
    f.guardStamina = maxStamina;
    f.guardState = 'off';
    f.guardHeld = false;
    f.guardNeedsRelease = false;
    f.guardElapsed = 0;
    f.guardRecoveryRemaining = 0;
    f.guardRegenAt = 0;
    f.hopReadyAt = 0;
    f.hop = null;
    f.dashReadyAt = 0;
    f.dash = null;
    f.evadingPose = false;
    f.evadeOutOfBounds = false;
    f.evadeArmed = true;
    f.evadeUntil = 0;
    f.evadeCooldownUntil = 0;
    f.evadeHits = [];
    f.motionInitialLift = 0;
  });
  internal.publish?.();
}

export function createQuestTutorialController() {
  let step: QuestTutorialStepId = 'orientation';
  let completedSteps = 0;
  let inRangeMoveSeconds = 0;
  let orientationElapsed = 0;
  let scriptedPunchCooldown = SCRIPTED_INITIAL_DELAY_S;
  let sparringElapsed = 0;
  let floorHealth = TUTORIAL_FLOOR_HEALTH;
  let punchComboCount = 0;
  const countedPunchImpactIds = new Set<number>();

  function configureCurrentStep(match: ArenaMatch) {
    const snap = match.getSnapshot();
    if (step === 'sparring') {
      floorHealth = 0;
      match.round.setAnalogMovement(null, snap.roundId, 'red');
      applyEasySparringCpu(match);
      resetFightersForSparringSafe(match);
      applyFloorHealth(match, 0);
      applyCpuEnabled(match, true);
      return;
    }
    floorHealth = TUTORIAL_FLOOR_HEALTH;
    applyCpuEnabled(match, false);
    applyFloorHealth(match, TUTORIAL_FLOOR_HEALTH);
    if (step === 'uppercut') {
      grantUppercutOpeningSafe(match, 'blue', UPPERCUT_GRANT_DURATION_S);
    }
    if (step !== 'block' && step !== 'dodge') {
      match.round.setAnalogMovement(null, snap.roundId, 'red');
    }
  }

  function transitionTo(
    nextStep: QuestTutorialStepId,
    match: ArenaMatch,
    hudMessage: string
  ): QuestTutorialStepTransition {
    const completedStep = step;
    completedSteps = Math.max(completedSteps, STEP_INDEX[nextStep]);
    step = nextStep;
    inRangeMoveSeconds = 0;
    orientationElapsed = 0;
    scriptedPunchCooldown = SCRIPTED_INITIAL_DELAY_S;
    if (nextStep === 'punch-combo' || completedStep === 'punch-combo') {
      punchComboCount = 0;
      countedPunchImpactIds.clear();
    }
    if (nextStep === 'sparring') sparringElapsed = 0;
    configureCurrentStep(match);
    return {
      completedStep,
      completedStepNumber: STEP_INDEX[completedStep] + 1,
      nextStep,
      hudMessage,
    };
  }

  function driveScriptedRed(match: ArenaMatch, dtSeconds: number, intervalSeconds: number) {
    const snap = match.getSnapshot();
    if (snap.stage !== 'fighting') return;
    const telemetry = match.getQuestCombatTelemetry();
    const red = snap.red;
    const inScriptRange = telemetry.distance <= telemetry.reach * 0.92;
    if (!inScriptRange && (red.mode === 'idle' || red.mode === 'walk')) {
      match.round.setAnalogMovement({ advance: 0.7, strafe: 0 }, snap.roundId, 'red');
      scriptedPunchCooldown = Math.max(0, scriptedPunchCooldown - dtSeconds);
      return;
    }
    match.round.setAnalogMovement(null, snap.roundId, 'red');
    if (!inScriptRange) return;
    scriptedPunchCooldown = Math.max(0, scriptedPunchCooldown - dtSeconds);
    if (scriptedPunchCooldown <= 1e-6) {
      if (match.round.command('punch', 'red', snap.roundId)) {
        scriptedPunchCooldown = intervalSeconds;
      }
    }
  }

  return {
    attach(match: ArenaMatch) {
      configureCurrentStep(match);
    },

    reset(match?: ArenaMatch) {
      step = 'orientation';
      completedSteps = 0;
      inRangeMoveSeconds = 0;
      orientationElapsed = 0;
      scriptedPunchCooldown = SCRIPTED_INITIAL_DELAY_S;
      sparringElapsed = 0;
      floorHealth = TUTORIAL_FLOOR_HEALTH;
      punchComboCount = 0;
      countedPunchImpactIds.clear();
      if (match) configureCurrentStep(match);
    },

    getHudState(punchProgress = 0): QuestTutorialHudState {
      const clampedProgress =
        step === 'punch-combo'
          ? punchComboCount
          : Math.min(3, Math.max(0, Math.floor(punchProgress)));
      let prompt: string | null = null;
      switch (step) {
        case 'orientation':
          prompt = 'LOOK AT YOUR HANDS & BODY — STAY IN THIS CENTER SPOT';
          break;
        case 'move-in-range':
          prompt =
            'LEFT STICK MOVES, RIGHT STICK TURNS TO LOOK AROUND — STEP INTO RANGE (GREEN GLOVE)';
          break;
        case 'dash':
          prompt = 'TILT LEFT STICK + PRESS A TO DASH (COSTS STAMINA)';
          break;
        case 'punch-combo':
          prompt = `LAND 3 CONCISE PUNCHES (NO SPAM) & SNAP BACK TO GUARD (${clampedProgress}/3)`;
          break;
        case 'uppercut':
          prompt = 'AIM FOR THE UPPERCUT! SCOOP UP & FORWARD WHILE RED';
          break;
        case 'block':
          prompt = 'KEEP HANDS UP BY YOUR CHIN (PURPLE SHIELD) & BLOCK A PUNCH';
          break;
        case 'dodge':
          prompt = 'LOWER HANDS & DUCK OR LEAN TO DODGE A PUNCH';
          break;
        case 'sparring':
          prompt =
            sparringElapsed < SPARRING_PROMPT_DURATION_S
              ? 'FINISH THE FIGHT! HANDS UP, CONCISE HITS & UPPERCUTS'
              : null;
          break;
      }
      return {
        step,
        stepIndex: STEP_INDEX[step],
        stepLabel: STEP_LABELS[step],
        prompt,
        completedSteps,
        sparringActive: step === 'sparring',
        punchComboCount,
      };
    },

    step(ctx: QuestTutorialStepContext): QuestTutorialStepTransition | null {
      const { match, dtSeconds, locomotionMagnitude, isDashing } = ctx;
      const snap = match.getSnapshot();
      if (snap.stage !== 'fighting') return null;

      if (floorHealth > 0) {
        applyFloorHealth(match, floorHealth);
      }

      const telemetry = match.getQuestCombatTelemetry();
      const inPunchRange = telemetry.distance <= telemetry.reach;

      switch (step) {
        case 'orientation': {
          orientationElapsed += dtSeconds;
          if (orientationElapsed + 1e-6 >= ORIENTATION_HOLD_S) {
            return transitionTo('move-in-range', match, 'CENTERED! NEXT: STEP INTO RANGE');
          }
          return null;
        }
        case 'move-in-range': {
          if (locomotionMagnitude > MOVE_IN_RANGE_STICK_THRESHOLD && inPunchRange) {
            inRangeMoveSeconds += dtSeconds;
            if (inRangeMoveSeconds + 1e-6 >= MOVE_IN_RANGE_REQUIRED_S) {
              return transitionTo('dash', match, 'IN RANGE! NEXT: DASH');
            }
          } else {
            inRangeMoveSeconds = 0;
          }
          return null;
        }
        case 'dash': {
          if (isDashing) {
            return transitionTo('punch-combo', match, 'DASH COMPLETE! NEXT: PUNCH COMBO');
          }
          return null;
        }
        case 'punch-combo': {
          if (punchComboCount >= 3) {
            return transitionTo('uppercut', match, 'COMBO READY! NEXT: UPPERCUT');
          }
          return null;
        }
        case 'uppercut': {
          if (
            (snap.blue.mode === 'idle' || snap.blue.mode === 'walk') &&
            !snap.blue.uppercutReady
          ) {
            grantUppercutOpeningSafe(match, 'blue', UPPERCUT_GRANT_DURATION_S);
          }
          return null;
        }
        case 'block': {
          driveScriptedRed(match, dtSeconds, BLOCK_DRILL_PUNCH_INTERVAL_S);
          return null;
        }
        case 'dodge': {
          driveScriptedRed(match, dtSeconds, DODGE_DRILL_PUNCH_INTERVAL_S);
          return null;
        }
        case 'sparring': {
          sparringElapsed += dtSeconds;
          return null;
        }
      }
    },

    onFeedback(
      evt: QuestCombatFeedbackEvent,
      match: ArenaMatch
    ): QuestTutorialStepTransition | null {
      const snap = match.getSnapshot();
      if (snap.stage !== 'fighting') return null;

      if (
        step === 'punch-combo' &&
        evt.attacker === 'blue' &&
        evt.defender === 'red' &&
        evt.attackKind === 'punch' &&
        (evt.kind === 'PLAYER_LANDED_HIT' ||
          (evt.kind === 'HEAVY_STAGGER' && evt.defender === 'red')) &&
        !countedPunchImpactIds.has(evt.id)
      ) {
        countedPunchImpactIds.add(evt.id);
        punchComboCount = Math.min(3, punchComboCount + 1);
        if (punchComboCount >= 3) {
          return transitionTo('uppercut', match, 'COMBO READY! NEXT: UPPERCUT');
        }
        return null;
      }

      if (
        step === 'uppercut' &&
        evt.attackKind === 'uppercut' &&
        (evt.kind === 'PLAYER_LANDED_HIT' ||
          (evt.kind === 'HEAVY_STAGGER' && evt.defender === 'red'))
      ) {
        return transitionTo('block', match, 'UPPERCUT LANDED! NEXT: BLOCK');
      }

      if (step === 'block' && evt.kind === 'PLAYER_SUCCESSFUL_BLOCK') {
        return transitionTo('dodge', match, 'GREAT BLOCK! NEXT: DODGE');
      }

      if (step === 'dodge' && evt.kind === 'SUCCESSFUL_DODGE') {
        return transitionTo('sparring', match, 'DRILLS COMPLETE — FINAL SPARRING!');
      }

      return null;
    },
  };
}

export type QuestTutorialController = ReturnType<typeof createQuestTutorialController>;
