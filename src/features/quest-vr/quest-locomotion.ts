import type { AnalogMovement } from '../arena-fighter/arena-controller.ts';
import {
  DEFAULT_CALIBRATION,
  wrap180,
  yawFromForward,
  type Calibration,
  type HeadSample,
} from './quest-head-rig.ts';
import type { QuestInputSample } from './quest-input.ts';
import type { QuestInputStatus } from './quest-input-source.ts';
import { QUEST_TUNING, type QuestMovementMode, type QuestTurnMode } from './quest-tuning.ts';

/** Radial deadzone rejecting Oculus Touch rest jitter while keeping smooth analog response. */
export const QUEST_STICK_DEADZONE = 0.15;
/** Maximum age (ms) for a native head sample before falling back to stable calibration yaw. */
export const QUEST_HEAD_SAMPLE_STALE_MS = 250;

const MIN_FORWARD_NORM = 1e-9;
const TRIG_SNAP_EPSILON = 1e-12;

export interface QuestLocomotionCommand extends AnalogMovement {
  active: boolean;
  magnitude: number;
}

export interface QuestHeadLocomotionState {
  sample?: HeadSample | null;
  calibration?: Pick<Calibration, 'yaw'> | null;
  lastValidYaw?: number | null;
  nowMs?: number;
  recentering?: boolean;
  refEpoch?: number | null;
  staleMs?: number;
}

export interface QuestResolvedHeadHeading {
  ok: boolean;
  headYaw: number | null;
  calibrationYaw: number;
  yawRelative: number;
  source:
    'live-head' | 'fallback-degenerate' | 'fallback-stale' | 'fallback-calibration' | 'recentering';
}

const NEUTRAL: QuestLocomotionCommand = { advance: 0, strafe: 0, active: false, magnitude: 0 };

function cleanZero(n: number): number {
  return n === 0 ? 0 : n;
}

function snapZero(n: number): number {
  return Math.abs(n) < TRIG_SNAP_EPSILON ? 0 : n;
}

function isHeadSampleForwardValid(sample: HeadSample | null | undefined): sample is HeadSample {
  if (!sample || typeof sample !== 'object' || !Number.isFinite(sample.t)) return false;
  const f = sample.forward;
  if (!Array.isArray(f) || f.length !== 3) return false;
  if (!Number.isFinite(f[0]) || !Number.isFinite(f[1]) || !Number.isFinite(f[2])) return false;
  return Math.hypot(f[0], f[1], f[2]) > MIN_FORWARD_NORM;
}

/**
 * Resolves the active horizontal head heading in OpenXR LOCAL space relative to calibration.yaw.
 * Projects onto the horizontal floor plane (pitch/roll invariant) and falls back cleanly when
 * horizontal projection degenerates (near-vertical gaze) or the head sample is missing/stale/invalid.
 */
export function resolveQuestHeadHeading(
  head?: QuestHeadLocomotionState | null
): QuestResolvedHeadHeading {
  const rawCalYaw = head?.calibration?.yaw;
  const calYaw =
    typeof rawCalYaw === 'number' && Number.isFinite(rawCalYaw)
      ? wrap180(rawCalYaw)
      : wrap180(DEFAULT_CALIBRATION.yaw);

  if (head?.recentering) {
    return {
      ok: false,
      headYaw: null,
      calibrationYaw: calYaw,
      yawRelative: 0,
      source: 'recentering',
    };
  }

  const sample = head?.sample;
  if (!isHeadSampleForwardValid(sample)) {
    return {
      ok: true,
      headYaw: calYaw,
      calibrationYaw: calYaw,
      yawRelative: 0,
      source: 'fallback-calibration',
    };
  }

  if (head?.nowMs !== undefined) {
    const staleMs =
      typeof head.staleMs === 'number' && Number.isFinite(head.staleMs) && head.staleMs > 0
        ? head.staleMs
        : QUEST_HEAD_SAMPLE_STALE_MS;
    if (!Number.isFinite(head.nowMs) || head.nowMs - sample.t > staleMs) {
      return {
        ok: true,
        headYaw: calYaw,
        calibrationYaw: calYaw,
        yawRelative: 0,
        source: 'fallback-stale',
      };
    }
  }

  const liveYaw = yawFromForward(sample.forward);
  if (liveYaw !== null) {
    return {
      ok: true,
      headYaw: liveYaw,
      calibrationYaw: calYaw,
      yawRelative: wrap180(liveYaw - calYaw),
      source: 'live-head',
    };
  }

  const fallbackYaw =
    typeof head?.lastValidYaw === 'number' && Number.isFinite(head.lastValidYaw)
      ? wrap180(head.lastValidYaw)
      : calYaw;
  return {
    ok: true,
    headYaw: fallbackYaw,
    calibrationYaw: calYaw,
    yawRelative: wrap180(fallbackYaw - calYaw),
    source: 'fallback-degenerate',
  };
}

/**
 * Pure two-axis left thumbstick mapping in the viewer's horizontal frame.
 *
 * OpenXR `/user/hand/left/input/thumbstick` uses +Y forward/up, -Y back/down,
 * -X left, +X right. Simulation `strafe` is positive left, negative right,
 * and `advance` is positive forward, negative retreat.
 */
export function mapLeftThumbstick(
  x: number,
  y: number,
  deadzone = QUEST_STICK_DEADZONE
): QuestLocomotionCommand {
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(deadzone) ||
    deadzone < 0 ||
    deadzone >= 1
  ) {
    return NEUTRAL;
  }
  const rawMagnitude = Math.hypot(x, y);
  if (rawMagnitude <= deadzone) return NEUTRAL;
  const clamped = Math.min(1, rawMagnitude);
  const magnitude = (clamped - deadzone) / (1 - deadzone);
  if (magnitude <= 0) return NEUTRAL;
  const nx = x / rawMagnitude;
  const ny = y / rawMagnitude;
  return {
    advance: cleanZero(ny * magnitude),
    strafe: cleanZero(-nx * magnitude),
    active: true,
    magnitude,
  };
}

/**
 * Maps left thumbstick `(x, y)` into the ring's body reference frame rotated by
 * `yawRelativeDeg = wrap180(headYaw - calibrationYaw)`, so stick +Y moves toward the
 * wearer's current horizontal look heading, -Y opposite, and -X/+X perpendicular left/right.
 */
export function mapViewRelativeThumbstick(
  x: number,
  y: number,
  yawRelativeDeg: number,
  deadzone = QUEST_STICK_DEADZONE
): QuestLocomotionCommand {
  if (!Number.isFinite(yawRelativeDeg)) return NEUTRAL;
  const stick = mapLeftThumbstick(x, y, deadzone);
  if (!stick.active) return NEUTRAL;
  const rad = (yawRelativeDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    advance: snapZero(stick.advance * cos - stick.strafe * sin),
    strafe: snapZero(stick.advance * sin + stick.strafe * cos),
    active: true,
    magnitude: stick.magnitude,
  };
}

export interface QuestMovementReference {
  mode?: QuestMovementMode;
  /** Opponent bearing minus the simulation body's yaw, in ring space. */
  opponentYawRelative?: number;
}

function mapMovementReference(
  x: number,
  y: number,
  heading: QuestResolvedHeadHeading,
  reference: QuestMovementReference,
  deadzone: number
): QuestLocomotionCommand {
  const yaw =
    reference.mode === 'opponent-relative' ? reference.opponentYawRelative : heading.yawRelative;
  if (typeof yaw !== 'number' || !Number.isFinite(yaw)) return NEUTRAL;
  return mapViewRelativeThumbstick(x, y, yaw, deadzone);
}

/**
 * Derives horizontal locomotion from the left controller thumbstick,
 * live unthrottled headset heading, and safety/recenter gates.
 */
export function questLocomotionFromInput(
  input: {
    sample: QuestInputSample | null;
    status: QuestInputStatus;
    menuFocused?: boolean;
    appActive?: boolean;
    head?: QuestHeadLocomotionState | null;
  } & QuestMovementReference,
  deadzone = QUEST_STICK_DEADZONE
): QuestLocomotionCommand {
  if (input.appActive === false || input.menuFocused === true) return NEUTRAL;
  if (input.status !== 'live' || !input.sample) return NEUTRAL;
  const { sample } = input;
  if (!sample.focused || !sample.actionsReady) return NEUTRAL;
  if (sample.left.tracking === 'lost' || !sample.left.thumbstick.active) return NEUTRAL;
  if (
    typeof sample.refEpoch === 'number' &&
    typeof input.head?.refEpoch === 'number' &&
    sample.refEpoch !== input.head.refEpoch
  ) {
    return NEUTRAL;
  }
  const heading = resolveQuestHeadHeading(input.head);
  if (!heading.ok) return NEUTRAL;
  return mapMovementReference(
    sample.left.thumbstick.x,
    sample.left.thumbstick.y,
    heading,
    input,
    deadzone
  );
}

export interface QuestDashTriggerState {
  armed: boolean;
  /**
   * Capture time (`sample.capturedNs`) of the A press that is still waiting to dash, or absent.
   * A press stays live for `QUEST_TUNING.dash.pressWindowMs` and produces at most one dash.
   */
  pressNs?: number | null;
}

export interface QuestDashInputEvaluation {
  nextState: QuestDashTriggerState;
  triggered: boolean;
  neutralized: boolean;
  direction: AnalogMovement | null;
}

/**
 * Evaluates a rising-edge A-button (`/user/hand/right/input/a/click` -> `right.buttons.primary`)
 * dash trigger against continuous controller state, live head heading, active fight state, and
 * safety gates. Never reads left-hand primary (X) and never fires on held startup/reconnect/focus
 * recovery.
 *
 * A rising edge opens one press window of `pressWindowMs` on the sample capture clock. Inside
 * it, every sample with a stick outside the deadzone asks `tryDash` (the controller, which still
 * enforces stamina, cooldown, attack/guard state and collision). The first accepted request ends
 * the press. A stick that leaves the deadzone a frame after A, or a cooldown/guard-exit that ends
 * just after the press, therefore still dashes; holding A never repeats a dash and a press never
 * outlives its window. Without `tryDash` the first request counts as accepted.
 *
 * `observeOnly` (a late sample inside a live catch-up batch) tracks A releases and presses but
 * neither requests a dash nor neutralizes one in flight.
 */
export function evaluateQuestDashInput(
  prevState: QuestDashTriggerState,
  input: {
    sample: QuestInputSample | null;
    status: QuestInputStatus;
    inActiveFight: boolean;
    menuFocused?: boolean;
    appActive?: boolean;
    recenterNeutral?: boolean;
    head?: QuestHeadLocomotionState | null;
    observeOnly?: boolean;
    tryDash?: (direction: AnalogMovement) => boolean;
    pressWindowMs?: number;
  } & QuestMovementReference,
  deadzone = QUEST_STICK_DEADZONE
): QuestDashInputEvaluation {
  const neutralResult = (neutralized: boolean): QuestDashInputEvaluation => ({
    nextState: { armed: false, pressNs: null },
    triggered: false,
    neutralized,
    direction: null,
  });
  const idle = (state: QuestDashTriggerState): QuestDashInputEvaluation => ({
    nextState: state,
    triggered: false,
    neutralized: false,
    direction: null,
  });

  if (input.appActive === false || input.menuFocused === true || input.recenterNeutral === true) {
    return neutralResult(true);
  }
  if (input.status !== 'live' || !input.sample) {
    return neutralResult(true);
  }
  const { sample } = input;
  if (!sample.focused || !sample.actionsReady) {
    return neutralResult(true);
  }
  if (
    typeof sample.refEpoch === 'number' &&
    typeof input.head?.refEpoch === 'number' &&
    sample.refEpoch !== input.head.refEpoch
  ) {
    return neutralResult(true);
  }
  const heading = resolveQuestHeadHeading(input.head);
  if (!heading.ok) {
    return neutralResult(true);
  }
  if (
    sample.left.tracking === 'lost' ||
    sample.right.tracking === 'lost' ||
    sample.right.buttons.primary === null
  ) {
    return neutralResult(true);
  }
  if (!input.inActiveFight) {
    return neutralResult(true);
  }

  const nowNs = Number.isFinite(sample.capturedNs) ? sample.capturedNs : null;
  const windowNs = Math.max(0, input.pressWindowMs ?? QUEST_TUNING.dash.pressWindowMs) * 1_000_000;
  const aDown = sample.right.buttons.primary;

  // Rising edge requires an observed false in the same valid, active-fight state.
  // Without a capture time the press can only act on its own edge sample.
  const edge = aDown === true && prevState.armed;
  let pressNs = edge ? nowNs : (prevState.pressNs ?? null);
  if (pressNs !== null && (nowNs === null || nowNs < pressNs || nowNs - pressNs > windowNs)) {
    pressNs = null;
  }
  const state: QuestDashTriggerState = { armed: aDown === false, pressNs };
  if ((!edge && pressNs === null) || input.observeOnly === true) return idle(state);

  if (!sample.left.thumbstick.active) return idle(state);
  const move = mapMovementReference(
    sample.left.thumbstick.x,
    sample.left.thumbstick.y,
    heading,
    input,
    deadzone
  );
  const len = Math.hypot(move.advance, move.strafe);
  if (!move.active || move.magnitude <= 0 || len <= 0) return idle(state);
  const direction = {
    advance: cleanZero(move.advance / len),
    strafe: cleanZero(move.strafe / len),
  };
  if (input.tryDash && !input.tryDash(direction)) return idle(state);
  return {
    nextState: { armed: state.armed, pressNs: null },
    triggered: true,
    neutralized: false,
    direction,
  };
}

export interface QuestPauseTriggerState {
  armed: boolean;
  lastToggleMs: number;
  menuAvailable: boolean | null;
}

export interface QuestPauseInputEvaluation {
  nextState: QuestPauseTriggerState;
  toggled: boolean;
  neutralized: boolean;
}

/**
 * Evaluates a rising-edge toggle on the left Oculus Touch Menu button
 * (`/user/hand/left/input/menu/click` -> `sample.left.buttons.menu`).
 * Requires observing `menu === false` in a focused, live, tracked frame before
 * arming; rejects held inputs across focus loss, tracking loss, reconnects, and recenter.
 */
export function evaluateQuestPauseInput(
  prevState: QuestPauseTriggerState,
  input: {
    sample: QuestInputSample | null;
    status: QuestInputStatus;
    canToggle: boolean;
    appActive?: boolean;
    recenterNeutral?: boolean;
    head?: QuestHeadLocomotionState | null;
    nowMs?: number;
  },
  debounceMs = QUEST_TUNING.pause.debounceMs
): QuestPauseInputEvaluation {
  const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : 0;
  const reset = (
    neutralized: boolean,
    menuAvailable: boolean | null = prevState.menuAvailable
  ): QuestPauseInputEvaluation => ({
    nextState: { armed: false, lastToggleMs: prevState.lastToggleMs, menuAvailable },
    toggled: false,
    neutralized,
  });

  if (input.appActive === false || input.recenterNeutral === true) return reset(true);
  if (input.status !== 'live' || !input.sample) return reset(true);
  const { sample } = input;
  if (!sample.focused || !sample.actionsReady) return reset(true);
  if (
    typeof sample.refEpoch === 'number' &&
    typeof input.head?.refEpoch === 'number' &&
    sample.refEpoch !== input.head.refEpoch
  ) {
    return reset(true);
  }
  if (input.head?.recentering) return reset(true);
  if (sample.left.tracking === 'lost') return reset(true);
  const menuDown = sample.left.buttons.menu;
  if (menuDown === null) return reset(true, false);
  if (!input.canToggle) return reset(true, true);

  if (menuDown === false) {
    return {
      nextState: { armed: true, lastToggleMs: prevState.lastToggleMs, menuAvailable: true },
      toggled: false,
      neutralized: false,
    };
  }

  if (!prevState.armed || nowMs - prevState.lastToggleMs < debounceMs) {
    return {
      nextState: { armed: false, lastToggleMs: prevState.lastToggleMs, menuAvailable: true },
      toggled: false,
      neutralized: false,
    };
  }

  return {
    nextState: { armed: false, lastToggleMs: nowMs, menuAvailable: true },
    toggled: true,
    neutralized: false,
  };
}

export interface QuestTurnTriggerState {
  snapArmed: boolean;
}

export interface QuestTurnInputEvaluation {
  nextState: QuestTurnTriggerState;
  deltaYawDeg: number;
}

/**
 * Evaluates right thumbstick horizontal turning (30 deg snap default or optional smooth turn).
 * Positive thumbstick X rotates right (increasing calibration.yaw).
 */
export function evaluateQuestTurnInput(
  prevState: QuestTurnTriggerState,
  input: {
    sample: QuestInputSample | null;
    status: QuestInputStatus;
    inActiveFight: boolean;
    menuFocused?: boolean;
    appActive?: boolean;
    recenterNeutral?: boolean;
    paused?: boolean;
    head?: QuestHeadLocomotionState | null;
    turnMode?: QuestTurnMode;
    snapAngleDeg?: number;
    smoothDegPerSec?: number;
    dtSeconds?: number;
  }
): QuestTurnInputEvaluation {
  const disarm = (): QuestTurnInputEvaluation => ({
    nextState: { snapArmed: false },
    deltaYawDeg: 0,
  });

  if (
    input.appActive === false ||
    input.menuFocused === true ||
    input.recenterNeutral === true ||
    input.paused === true ||
    !input.inActiveFight
  ) {
    return disarm();
  }
  if (input.status !== 'live' || !input.sample) return disarm();
  const { sample } = input;
  if (!sample.focused || !sample.actionsReady || sample.right.tracking === 'lost') return disarm();
  if (
    typeof sample.refEpoch === 'number' &&
    typeof input.head?.refEpoch === 'number' &&
    sample.refEpoch !== input.head.refEpoch
  ) {
    return disarm();
  }
  if (input.head?.recentering) return disarm();

  const mode = input.turnMode ?? 'snap';
  const hold = (): QuestTurnInputEvaluation => ({ nextState: prevState, deltaYawDeg: 0 });
  // Smooth yaw is continuous: an inactive stick yields no delta and keeps the latch.
  // Snap still disarms when the stick goes inactive so the next deflection can re-arm.
  if (!sample.right.thumbstick.active) return mode === 'smooth' ? hold() : disarm();

  const x = sample.right.thumbstick.x;
  if (!Number.isFinite(x)) return mode === 'smooth' ? hold() : disarm();

  const deadzone = QUEST_TUNING.turn.deadzone;
  if (mode === 'smooth') {
    const dt =
      typeof input.dtSeconds === 'number' && Number.isFinite(input.dtSeconds) && input.dtSeconds > 0
        ? Math.min(0.1, input.dtSeconds)
        : 0;
    if (Math.abs(x) <= deadzone || dt <= 0) return hold();
    const mag = (Math.min(1, Math.abs(x)) - deadzone) / (1 - deadzone);
    const rate = input.smoothDegPerSec ?? 120;
    return {
      nextState: prevState,
      deltaYawDeg: Math.sign(x) * mag * rate * dt,
    };
  }

  const absX = Math.abs(x);
  if (absX <= QUEST_TUNING.turn.snapReleaseThreshold) {
    return {
      nextState: { snapArmed: true },
      deltaYawDeg: 0,
    };
  }
  if (absX < QUEST_TUNING.turn.snapEngageThreshold || !prevState.snapArmed) {
    return { nextState: prevState, deltaYawDeg: 0 };
  }
  const snapDeg = Math.max(
    QUEST_TUNING.turn.minSnapDeg,
    Math.min(QUEST_TUNING.turn.maxSnapDeg, input.snapAngleDeg ?? 30)
  );
  return {
    nextState: { snapArmed: false },
    deltaYawDeg: Math.sign(x) * snapDeg,
  };
}
