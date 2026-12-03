import {
  gameplayHeadPose,
  type Calibration,
  type HeadSample,
  type Vec3 as HeadVec3,
} from './quest-head-rig.ts';
import type { QuestHand, QuestHandSample, QuestInputSample, Vec3 } from './quest-input.ts';
import { QUEST_INPUT_STALE_NS, type QuestInputStatus } from './quest-input-source.ts';

/**
 * Offline gesture preparation for Quest 06.
 *
 * Supports both OpenXR aim poses (`poseSource: 'aim'`, used by the authored
 * synthetic corpus) and OpenXR grip poses (`poseSource: 'grip'`, added in Stage
 * 05B via `sample.left.grip` / `sample.right.grip`). In `'grip'` mode, missing
 * or untracked grip poses never fall back to aim poses. Body forward matches
 * `forward(yaw)` and `gameplayHeadPose`: yaw 0 faces +Z, yaw 180 (the default
 * calibration) faces -Z. Motion time uses `capturedNs` only. `displayTimeNs` is
 * XrTime and is ignored.
 *
 * An upward gesture is always an `uppercut` attempt. This module does not read
 * `uppercutReady` and does not turn that attempt into a punch. `ArenaMatch`
 * remains the eligibility and recovery authority. Stage 06 `QuestArenaSession`
 * wires `poseSource: 'grip'` into Quest solo fights; none of the distances or
 * durations were measured on a Quest.
 */
export const QUEST_GESTURE_THRESHOLD_BASIS = 'provisional-unmeasured' as const;

export type QuestGesturePoseSource = 'aim' | 'grip';

export interface QuestGestureThresholds {
  punchForwardM: number;
  punchMaxUpRatio: number;
  punchMaxLateralM: number;
  uppercutUpM: number;
  uppercutMinUpRatio: number;
  uppercutMaxLateralM: number;
  startSpeedMps: number;
  settleSpeedMps: number;
  peakReversalM?: number;
  /** Live punch settle. Absent on the provisional corpus, which keeps the legacy gate. */
  punchFastForwardMps?: number;
  punchFastCaptures?: number;
  punchReleaseSpeedMps?: number;
  punchReleaseReversalM?: number;
  punchTravelHoldNs?: number;
  discontinuityM: number;
  maxCaptureGapNs: number;
  maxSampleAgeNs: number;
  rearmRetreatRatio: number;
  guardHoldNs: number;
  guardExitGraceNs?: number;
  guardMaxSpeedMps: number;
  guardForwardMinM: number;
  guardForwardMaxM: number;
  guardUpMinM: number;
  guardUpMaxM: number;
  guardLateralMaxM: number;
  duckEnterM: number;
  weaveEnterM: number;
}

/** Authored so the synthetic fixtures are deterministic. Not a headset calibration. */
export const PROVISIONAL_QUEST_GESTURE_THRESHOLDS: QuestGestureThresholds = {
  punchForwardM: 0.18,
  punchMaxUpRatio: 0.6,
  punchMaxLateralM: 0.1,
  uppercutUpM: 0.12,
  uppercutMinUpRatio: 1.2,
  uppercutMaxLateralM: 0.1,
  startSpeedMps: 0.5,
  settleSpeedMps: 0.25,
  discontinuityM: 0.45,
  maxCaptureGapNs: 250_000_000,
  maxSampleAgeNs: QUEST_INPUT_STALE_NS,
  rearmRetreatRatio: 0.5,
  guardHoldNs: 120_000_000,
  guardMaxSpeedMps: 0.3,
  guardForwardMinM: 0.15,
  guardForwardMaxM: 0.45,
  guardUpMinM: -0.1,
  guardUpMaxM: 0.25,
  guardLateralMaxM: 0.4,
  duckEnterM: 0.15,
  weaveEnterM: 0.12,
};

/** Responsive Quest headset combat thresholds used by live play sessions. */
export const QUEST_COMBAT_GESTURE_THRESHOLDS: QuestGestureThresholds = {
  ...PROVISIONAL_QUEST_GESTURE_THRESHOLDS,
  punchForwardM: 0.12,
  punchMaxUpRatio: 0.6,
  punchMaxLateralM: 0.28,
  // A headset uppercut scoops forward as it rises. 0.08 m and 0.6x forward
  // accept that arc. Two upward-dominant samples can still win below the ratio.
  uppercutUpM: 0.08,
  uppercutMinUpRatio: 0.6,
  uppercutMaxLateralM: 0.3,
  startSpeedMps: 0.4,
  settleSpeedMps: 0.32,
  peakReversalM: 0.035,
  punchFastForwardMps: 0.55,
  punchFastCaptures: 2,
  punchReleaseSpeedMps: 0.5,
  punchReleaseReversalM: 0.02,
  punchTravelHoldNs: 80_000_000,
  rearmRetreatRatio: 0.45,
  guardHoldNs: 55_000_000,
  guardExitGraceNs: 75_000_000,
  guardMaxSpeedMps: 0.65,
  guardForwardMinM: 0.12,
  guardForwardMaxM: 0.52,
  guardUpMinM: -0.26,
  guardUpMaxM: 0.28,
  guardLateralMaxM: 0.19,
};

export type QuestGestureHandFilter = 'both' | 'left' | 'right';

export interface QuestBodyFrame {
  /** Degrees. 0: body forward is world +Z. 180: body forward is world -Z. */
  yaw: number;
  origin: Vec3;
}

/** Default matches `DEFAULT_CALIBRATION.yaw`, so world +Z is not a punch. */
export const DEFAULT_QUEST_GESTURE_FRAME: QuestBodyFrame = {
  yaw: 180,
  origin: [0, 0, 0],
};

export interface QuestGestureObservation {
  sample: QuestInputSample | null;
  status: QuestInputStatus;
  head?: HeadSample | null;
  calibration?: Calibration | null;
  headRefEpoch?: number | null;
  recentering?: boolean;
  /** Same monotonic origin as capturedNs. Optional for synthetic callers without a clock. */
  nowNs?: number | null;
}

export interface BodyPoint {
  forward: number;
  lateral: number;
  up: number;
}

export type QuestGestureIntent =
  | { type: 'punch'; hand: QuestHand; capturedNs: number }
  | { type: 'uppercut'; hand: QuestHand; capturedNs: number }
  | { type: 'guard'; held: boolean; capturedNs: number }
  | {
      type: 'head';
      duck: boolean;
      weave: boolean;
      verticalM: number;
      lateralM: number;
      forwardM: number;
      clamped: boolean;
      outOfBounds: boolean;
      t: number;
    };

export interface QuestGestureSnapshot {
  guard: boolean;
  generation: number | null;
  refEpoch: number | null;
  poseSource: QuestGesturePoseSource;
  head: {
    duck: boolean;
    weave: boolean;
    verticalM: number;
    lateralM: number;
    forwardM: number;
    clamped: boolean;
    outOfBounds: boolean;
  } | null;
}

interface HandMemory {
  prev: { capturedNs: number; position: Vec3; body: BodyPoint; stance: BodyPoint } | null;
  excursion: {
    start: BodyPoint;
    /** `start` measured in the stance frame, for the guard test. */
    startStance: BodyPoint;
    startWorld: Vec3;
    yaw: number;
    maxForward: BodyPoint;
    maxForwardWorld: Vec3;
    maxUp: BodyPoint;
    maxUpWorld: Vec3;
    travelCrossedNs: number | null;
    fastForwardStreak: number;
    maxFastForwardStreak: number;
    prevDeltaForward: number;
    prevDeltaUp: number;
    upDominantStreak: number;
    /** Samples that set a new height while upward speed beat forward speed. */
    upDominantSamplesAtPeak: number;
    /** Metres of that upward-dominant climb. */
    upDominantRise: number;
  } | null;
  usable: boolean;
  speed: number;
  armed: boolean;
  strikeStart: BodyPoint | null;
  strikeStartWorld: Vec3 | null;
  strikeYaw: number;
  strikePeak: BodyPoint | null;
  strikePeakWorld: Vec3 | null;
  rearmDistance: number;
  rearmRetreatM: number;
  /** Excursion that just produced a strike. Read before the next hand sample. */
  completedStrike: {
    type: 'punch' | 'uppercut';
    maxFastForwardStreak: number;
    maxForward: number;
    startedInGuard: boolean;
  } | null;
}

const NS_PER_S = 1_000_000_000;

function finiteVec(value: readonly number[] | null | undefined, length: number): boolean {
  return !!value && value.length >= length && value.slice(0, length).every(Number.isFinite);
}

/** Body axes shared with `gameplayHeadPose`. +lateral is the body's right. */
export function questGestureBodyPoint(world: Vec3, frame: QuestBodyFrame): BodyPoint {
  const dx = world[0] - frame.origin[0];
  const dy = world[1] - frame.origin[1];
  const dz = world[2] - frame.origin[2];
  const radians = (frame.yaw * Math.PI) / 180;
  const sin = Math.sin(radians);
  const cos = Math.cos(radians);
  return {
    forward: dx * sin + dz * cos,
    lateral: -dx * cos + dz * sin,
    up: dy,
  };
}

function blankHand(): HandMemory {
  return {
    prev: null,
    excursion: null,
    usable: false,
    speed: Number.POSITIVE_INFINITY,
    armed: true,
    strikeStart: null,
    strikeStartWorld: null,
    strikeYaw: 0,
    strikePeak: null,
    strikePeakWorld: null,
    rearmDistance: 0,
    rearmRetreatM: 0,
    completedStrike: null,
  };
}

function yawFromForward(fwd: readonly number[] | null | undefined): number | null {
  if (!fwd || fwd.length < 3) return null;
  const x = fwd[0];
  const z = fwd[2];
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  if (Math.hypot(x, z) < 0.25) return null;
  return (Math.atan2(x, z) * 180) / Math.PI;
}

const GAZE_ALIGN_FULL_RAD = (45 * Math.PI) / 180;
const GAZE_ALIGN_NONE_RAD = (70 * Math.PI) / 180;

/**
 * Body forward follows the gaze, but a fist travels wherever the player aims.
 * Turning the head off the punch line shortens the measured forward travel by
 * the cosine of that angle, and hands that converge toward the centre line
 * shorten it more for the hand on the side the head turned toward. That made
 * compact jabs register for one hand and not the other.
 * Travel inside 45 degrees of the gaze counts by its full horizontal length,
 * fading to the plain forward component at 70 degrees. Lateral and up stay as
 * measured, so the lateral gate, the uppercut ratio and sideways sweeps beyond
 * the cone are unchanged. Live head-following play only.
 */
function gazeAlignedTravel(delta: BodyPoint): BodyPoint {
  if (delta.forward <= 0) return delta;
  const angle = Math.atan2(Math.abs(delta.lateral), delta.forward);
  if (angle >= GAZE_ALIGN_NONE_RAD) return delta;
  const weight =
    angle <= GAZE_ALIGN_FULL_RAD
      ? 1
      : (GAZE_ALIGN_NONE_RAD - angle) / (GAZE_ALIGN_NONE_RAD - GAZE_ALIGN_FULL_RAD);
  const horizontal = Math.hypot(delta.forward, delta.lateral);
  return {
    forward: delta.forward + (horizontal - delta.forward) * weight,
    lateral: delta.lateral,
    up: delta.up,
  };
}

const STANCE_MIN_SEPARATION_M = 0.12;
const STANCE_MAX_SEPARATION_M = 0.7;
const STANCE_MAX_OFFSET_DEG = 55;

/**
 * Guard is "both hands up in front of the chin", but the body frame follows the
 * gaze. Looking even 10 degrees off the hands pushes one resting hand across the
 * forward and lateral limits, so raising into guard threw a spurious strike for
 * that hand only and the guard never latched past about 20 degrees. The side
 * flipped with the head turn, so one hand punched and the other did not.
 * With both hands tracked side by side, the line between them is the torso
 * heading: forward is its right-handed perpendicular. The guard region
 * is also measured in that frame. The live guard box accepts a hand that either
 * frame places in guard. A few centimetres of stagger between the hands tilts
 * the line by about 10 degrees, so the gaze frame stays in that vote and the
 * box can only be more tolerant than gaze alone. "Started in guard", which keeps
 * a strike thrown from rest, uses the stance frame alone: a wide open stance
 * can look like guard from a turned head, and it is not one. Gaze is the
 * fallback when the hands are together, far apart, or more than 55 degrees from
 * the gaze.
 */
function stanceFrameFor(
  sample: QuestInputSample,
  gaze: QuestBodyFrame,
  poseSource: QuestGesturePoseSource
): QuestBodyFrame {
  const left = extractHandPosition('left', sample.left, poseSource);
  const right = extractHandPosition('right', sample.right, poseSource);
  if (!left || !right) return gaze;
  const vx = right[0] - left[0];
  const vz = right[2] - left[2];
  const separation = Math.hypot(vx, vz);
  if (separation < STANCE_MIN_SEPARATION_M || separation > STANCE_MAX_SEPARATION_M) return gaze;
  const handsYaw = (Math.atan2(vz, -vx) * 180) / Math.PI;
  const offset = ((((handsYaw - gaze.yaw) % 360) + 540) % 360) - 180;
  if (Math.abs(offset) > STANCE_MAX_OFFSET_DEG) return gaze;
  return { yaw: gaze.yaw + offset, origin: gaze.origin };
}

function blankPeak(): BodyPoint {
  return { forward: Number.NEGATIVE_INFINITY, lateral: 0, up: Number.NEGATIVE_INFINITY };
}

function sub(a: BodyPoint, b: BodyPoint): BodyPoint {
  return { forward: a.forward - b.forward, lateral: a.lateral - b.lateral, up: a.up - b.up };
}

function bodyDistance(a: BodyPoint, b: BodyPoint): number {
  return Math.hypot(a.forward - b.forward, a.lateral - b.lateral, a.up - b.up);
}

function worldDistance(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function resolveThresholds(partial?: Partial<QuestGestureThresholds>): QuestGestureThresholds {
  return { ...PROVISIONAL_QUEST_GESTURE_THRESHOLDS, ...partial };
}

function resolveFrame(frame?: QuestBodyFrame): QuestBodyFrame {
  if (!frame || !Number.isFinite(frame.yaw) || !finiteVec(frame.origin, 3)) {
    return DEFAULT_QUEST_GESTURE_FRAME;
  }
  return { yaw: frame.yaw, origin: [frame.origin[0], frame.origin[1], frame.origin[2]] };
}

function extractHandPosition(
  hand: QuestHand,
  sample: QuestHandSample | null | undefined,
  poseSource: QuestGesturePoseSource
): Vec3 | null {
  if (!sample || sample.hand !== hand) return null;
  const pose = poseSource === 'grip' ? sample.grip : sample;
  if (!pose || pose.tracking !== 'tracked' || !finiteVec(pose.position, 3)) {
    return null;
  }
  return pose.position as Vec3;
}

export function createQuestGestureClassifier(options?: {
  thresholds?: Partial<QuestGestureThresholds>;
  frame?: QuestBodyFrame;
  hands?: QuestGestureHandFilter;
  poseSource?: QuestGesturePoseSource;
  followLiveHead?: boolean;
}) {
  let thresholds = resolveThresholds(options?.thresholds);
  let frame = resolveFrame(options?.frame);
  let activeFrame = frame;
  /** Same origin as `activeFrame`, yaw follows the hands. Guard tests only. */
  let stanceFrame = frame;
  const hands = options?.hands ?? 'both';
  const poseSource: QuestGesturePoseSource = options?.poseSource ?? 'aim';
  const followLiveHead = options?.followLiveHead === true;
  let generation: number | null = null;
  let refEpoch: number | null = null;
  let lastCapturedNs = 0;
  let guard = false;
  let holdStart: number | null = null;
  let dropStart: number | null = null;
  let duck = false;
  let weave = false;
  let head: QuestGestureSnapshot['head'] = null;
  const memory: Record<QuestHand, HandMemory> = { left: blankHand(), right: blankHand() };

  function allows(hand: QuestHand): boolean {
    return hands === 'both' || hands === hand;
  }

  function resetHands() {
    memory.left = blankHand();
    memory.right = blankHand();
    holdStart = null;
    dropStart = null;
  }

  function releaseGuard(out: QuestGestureIntent[], capturedNs: number) {
    holdStart = null;
    dropStart = null;
    if (!guard) return;
    guard = false;
    out.push({ type: 'guard', held: false, capturedNs });
  }

  function dropContinuity() {
    for (const hand of ['left', 'right'] as const) {
      memory[hand].prev = null;
      memory[hand].excursion = null;
      memory[hand].usable = false;
      memory[hand].speed = Number.POSITIVE_INFINITY;
    }
  }

  function classify(
    hand: QuestHand,
    excursion: NonNullable<HandMemory['excursion']>,
    capturedNs: number
  ) {
    const up = excursion.maxUp;
    const fwd = excursion.maxForward;
    const upTravelOk = up.up >= thresholds.uppercutUpM;
    const lateralOk = Math.abs(up.lateral) <= thresholds.uppercutMaxLateralM;
    const ratioOk = up.up >= thresholds.uppercutMinUpRatio * Math.max(up.forward, 0);
    // Net forward can exceed the ratio after a scoop. A two-sample climb whose
    // upward speed beat its forward speed still wins, short of a flat punch.
    const riseWins =
      upTravelOk &&
      lateralOk &&
      excursion.upDominantSamplesAtPeak >= 2 &&
      excursion.upDominantRise + 1e-6 >= thresholds.uppercutUpM * 0.5 &&
      up.up + 1e-6 >= 0.45 * Math.max(up.forward, 0);
    if (upTravelOk && lateralOk && (ratioOk || riseWins)) {
      return { type: 'uppercut' as const, hand, capturedNs };
    }
    if (
      fwd.forward >= thresholds.punchForwardM &&
      fwd.up <= thresholds.punchMaxUpRatio * fwd.forward &&
      Math.abs(fwd.lateral) <= thresholds.punchMaxLateralM
    ) {
      return { type: 'punch' as const, hand, capturedNs };
    }
    return null;
  }

  function consumeHand(
    hand: QuestHand,
    sample: QuestHandSample | null | undefined,
    capturedNs: number,
    strikes: QuestGestureIntent[]
  ) {
    const state = memory[hand];
    state.usable = false;
    state.speed = Number.POSITIVE_INFINITY;
    const position = extractHandPosition(hand, sample, poseSource);
    if (!position) {
      state.excursion = null;
      state.prev = null;
      return;
    }
    const body = questGestureBodyPoint(position, activeFrame);
    const stance = questGestureBodyPoint(position, stanceFrame);
    const prev = state.prev;
    state.prev = { capturedNs, position, body, stance };
    if (!prev) {
      state.usable = true;
      state.speed = 0;
      return;
    }
    const dtNs = capturedNs - prev.capturedNs;
    if (dtNs <= 0) {
      state.prev = null;
      state.excursion = null;
      return;
    }
    const distance = worldDistance(position, prev.position);
    if (dtNs > thresholds.maxCaptureGapNs || distance > thresholds.discontinuityM) {
      state.excursion = null;
      return;
    }
    const speed = distance / (dtNs / NS_PER_S);
    state.usable = true;
    state.speed = speed;
    if (!state.armed) {
      const nearStart =
        followLiveHead && state.strikeStartWorld
          ? worldDistance(position, state.strikeStartWorld) <= state.rearmDistance
          : state.strikeStart !== null &&
            bodyDistance(body, state.strikeStart) <= state.rearmDistance;
      const retreat =
        followLiveHead && state.strikePeakWorld
          ? questGestureBodyPoint(state.strikePeakWorld, { yaw: state.strikeYaw, origin: position })
          : state.strikePeak && sub(state.strikePeak, body);
      const retreatedFromPeak =
        retreat !== null &&
        (retreat.forward >= state.rearmRetreatM || retreat.up >= state.rearmRetreatM);
      if (nearStart || retreatedFromPeak) {
        state.armed = true;
        state.excursion = null;
      }
      return;
    }
    if (!state.excursion) {
      if (speed < thresholds.startSpeedMps) return;
      state.excursion = {
        start: prev.body,
        startStance: prev.stance,
        startWorld: prev.position,
        yaw: activeFrame.yaw,
        maxForward: blankPeak(),
        maxForwardWorld: prev.position,
        maxUp: blankPeak(),
        maxUpWorld: prev.position,
        travelCrossedNs: null,
        fastForwardStreak: 0,
        maxFastForwardStreak: 0,
        prevDeltaForward: 0,
        prevDeltaUp: 0,
        upDominantStreak: 0,
        upDominantSamplesAtPeak: 0,
        upDominantRise: 0,
      };
    }
    const excursion = state.excursion;
    let delta = followLiveHead
      ? gazeAlignedTravel(
          questGestureBodyPoint(position, { yaw: excursion.yaw, origin: excursion.startWorld })
        )
      : sub(body, excursion.start);
    // Pulling the fist backward before extending (cock/hitch) must re-anchor the strike
    // start rather than stealing forward travel or stalling on turnaround.
    if (
      delta.forward < -0.012 &&
      delta.up <= 0.01 &&
      excursion.maxForward.forward < 0.02 &&
      excursion.maxUp.up < 0.02
    ) {
      excursion.start = body;
      excursion.startStance = stance;
      excursion.startWorld = position;
      excursion.maxForward = blankPeak();
      excursion.maxForwardWorld = position;
      excursion.maxUp = blankPeak();
      excursion.maxUpWorld = position;
      excursion.prevDeltaForward = 0;
      excursion.prevDeltaUp = 0;
      excursion.fastForwardStreak = 0;
      excursion.upDominantStreak = 0;
      delta = { forward: 0, lateral: 0, up: 0 };
    }
    const dtSeconds = dtNs / NS_PER_S;
    const upVelocity = dtSeconds > 0 ? (delta.up - excursion.prevDeltaUp) / dtSeconds : 0;
    const forwardVelocity =
      dtSeconds > 0 ? (delta.forward - excursion.prevDeltaForward) / dtSeconds : 0;
    const upDominant = upVelocity > 0 && upVelocity >= Math.abs(forwardVelocity);
    excursion.upDominantStreak = upDominant ? excursion.upDominantStreak + 1 : 0;
    if (delta.forward > excursion.maxForward.forward) {
      excursion.maxForward = delta;
      excursion.maxForwardWorld = position;
    }
    if (delta.up > excursion.maxUp.up) {
      const gained =
        excursion.maxUp.up === Number.NEGATIVE_INFINITY
          ? Math.max(0, delta.up)
          : delta.up - excursion.maxUp.up;
      if (upDominant && gained > 0) {
        excursion.upDominantRise += gained;
        excursion.upDominantSamplesAtPeak = excursion.upDominantStreak;
      }
      excursion.maxUp = delta;
      excursion.maxUpWorld = position;
    }
    excursion.prevDeltaUp = delta.up;
    excursion.prevDeltaForward = delta.forward;
    const punchEase =
      thresholds.punchFastForwardMps !== undefined ||
      thresholds.punchReleaseSpeedMps !== undefined ||
      thresholds.punchReleaseReversalM !== undefined ||
      thresholds.punchTravelHoldNs !== undefined;
    if (punchEase) {
      const fastMps = thresholds.punchFastForwardMps ?? Number.POSITIVE_INFINITY;
      excursion.fastForwardStreak =
        forwardVelocity >= fastMps ? excursion.fastForwardStreak + 1 : 0;
      excursion.maxFastForwardStreak = Math.max(
        excursion.maxFastForwardStreak,
        excursion.fastForwardStreak
      );
      if (
        excursion.travelCrossedNs === null &&
        excursion.maxForward.forward >= thresholds.punchForwardM
      ) {
        excursion.travelCrossedNs = capturedNs;
      }
    }
    const reversalM = thresholds.peakReversalM ?? 0;
    const reversedFromPeak =
      reversalM > 0 &&
      ((excursion.maxForward.forward >= thresholds.punchForwardM &&
        delta.forward <= excursion.maxForward.forward - reversalM) ||
        (excursion.maxUp.up >= thresholds.uppercutUpM &&
          delta.up <= excursion.maxUp.up - reversalM));
    const legacyHold = speed >= thresholds.settleSpeedMps && !reversedFromPeak;
    const travelCrossed = excursion.maxForward.forward >= thresholds.punchForwardM;
    const releaseReversal = thresholds.punchReleaseReversalM ?? Number.POSITIVE_INFINITY;
    const punchReversal =
      punchEase && travelCrossed && delta.forward <= excursion.maxForward.forward - releaseReversal;
    const heldNs = excursion.travelCrossedNs === null ? 0 : capturedNs - excursion.travelCrossedNs;
    // Fast completion needs a full jab (threshold + 2 cm). A 0.12 m gate still
    // accepts a short punch once it slows, reverses, or holds, but it must not
    // close a forward chamber before an uppercut scoop starts to rise.
    const fastTravel = excursion.maxForward.forward >= thresholds.punchForwardM + 0.02;
    const punchReady =
      punchEase &&
      travelCrossed &&
      ((excursion.fastForwardStreak >= (thresholds.punchFastCaptures ?? 2) && fastTravel) ||
        speed < (thresholds.punchReleaseSpeedMps ?? Number.NEGATIVE_INFINITY) ||
        punchReversal ||
        heldNs >= (thresholds.punchTravelHoldNs ?? Number.POSITIVE_INFINITY));
    const finish = (intent: ReturnType<typeof classify>) => {
      const done = state.excursion;
      state.excursion = null;
      if (!intent || !done) return;
      state.armed = false;
      state.strikeStart = done.start;
      state.strikeStartWorld = done.startWorld;
      state.strikeYaw = done.yaw;
      const peakDelta = intent.type === 'uppercut' ? done.maxUp : done.maxForward;
      state.strikePeakWorld = intent.type === 'uppercut' ? done.maxUpWorld : done.maxForwardWorld;
      state.strikePeak = {
        forward: done.start.forward + peakDelta.forward,
        lateral: done.start.lateral + peakDelta.lateral,
        up: done.start.up + peakDelta.up,
      };
      const travel = bodyDistance(peakDelta, { forward: 0, lateral: 0, up: 0 });
      state.rearmDistance = travel * (1 - thresholds.rearmRetreatRatio);
      state.rearmRetreatM = Math.min(0.11, Math.max(0.06, travel * thresholds.rearmRetreatRatio));
      state.completedStrike = {
        type: intent.type,
        maxFastForwardStreak: done.maxFastForwardStreak,
        maxForward: done.maxForward.forward,
        startedInGuard: inGuardRegion(done.startStance),
      };
      if (allows(hand)) strikes.push(intent);
    };
    if (!punchEase) {
      if (legacyHold) return;
      finish(classify(hand, excursion, capturedNs));
      return;
    }
    const intent = classify(hand, excursion, capturedNs);
    if (intent?.type === 'uppercut') {
      if (legacyHold) return;
      finish(intent);
      return;
    }
    if (intent?.type === 'punch') {
      // Keep the excursion open while the hand is still climbing into an uppercut.
      const climbing =
        excursion.upDominantStreak > 0 &&
        excursion.maxUp.up < thresholds.uppercutUpM &&
        Math.abs(excursion.maxUp.lateral) <= thresholds.uppercutMaxLateralM;
      if (climbing && legacyHold) return;
      if (!punchReady && legacyHold) return;
      finish(intent);
      return;
    }
    if (legacyHold) return;
    state.excursion = null;
  }

  function inGuardRegion({ forward, lateral, up }: BodyPoint): boolean {
    return (
      forward >= thresholds.guardForwardMinM &&
      forward <= thresholds.guardForwardMaxM &&
      up >= thresholds.guardUpMinM &&
      up <= thresholds.guardUpMaxM &&
      Math.abs(lateral) <= thresholds.guardLateralMaxM
    );
  }

  function inGuardBox(hand: QuestHand): boolean {
    const state = memory[hand];
    if (!state.usable || !state.prev) return false;
    return inGuardRegion(state.prev.body) || inGuardRegion(state.prev.stance);
  }

  function inGuardVolume(hand: QuestHand): boolean {
    return memory[hand].speed <= thresholds.guardMaxSpeedMps && inGuardBox(hand);
  }

  function consumeGuard(capturedNs: number, out: QuestGestureIntent[]) {
    if (inGuardVolume('left') && inGuardVolume('right')) {
      dropStart = null;
      if (holdStart === null) holdStart = capturedNs;
      if (!guard && capturedNs - holdStart >= thresholds.guardHoldNs) {
        guard = true;
        out.push({ type: 'guard', held: true, capturedNs });
      }
      return;
    }
    holdStart = null;
    if (!guard) return;
    const graceNs = thresholds.guardExitGraceNs ?? 0;
    if (graceNs <= 0) {
      releaseGuard(out, capturedNs);
      return;
    }
    if (dropStart === null) dropStart = capturedNs;
    if (capturedNs - dropStart >= graceNs) {
      releaseGuard(out, capturedNs);
    }
  }

  function observeHead(obs: QuestGestureObservation, out: QuestGestureIntent[]) {
    if (obs.recentering === true) return;
    const sample = obs.head;
    const calibration = obs.calibration;
    if (
      !sample ||
      !calibration ||
      !Number.isFinite(sample.t) ||
      !finiteVec(sample.position, 3) ||
      !finiteVec(calibration.origin, 3) ||
      !Number.isFinite(calibration.yaw)
    ) {
      return;
    }
    const pose = gameplayHeadPose(calibration, {
      t: sample.t,
      position: sample.position as HeadVec3,
      forward: sample.forward,
      up: sample.up,
    });
    const nextDuck = pose.vertical <= -thresholds.duckEnterM;
    const nextWeave = Math.abs(pose.lateral) >= thresholds.weaveEnterM;
    head = {
      duck: nextDuck,
      weave: nextWeave,
      verticalM: pose.vertical,
      lateralM: pose.lateral,
      forwardM: pose.forward,
      clamped: pose.clamped,
      outOfBounds: pose.outOfBounds,
    };
    if (nextDuck === duck && nextWeave === weave) return;
    duck = nextDuck;
    weave = nextWeave;
    out.push({ type: 'head', ...head, t: sample.t });
  }

  function isSampleStale(sample: QuestInputSample, nowNs: number | null | undefined): boolean {
    if (poseSource === 'grip' && nowNs === null) return true;
    if (typeof nowNs !== 'number') return false;
    if (!Number.isFinite(nowNs) || nowNs < sample.capturedNs) return true;
    return nowNs - sample.capturedNs > thresholds.maxSampleAgeNs;
  }

  return {
    get thresholds() {
      return { ...thresholds };
    },
    thresholdBasis: QUEST_GESTURE_THRESHOLD_BASIS,
    poseSource,
    push(observation: QuestGestureObservation): QuestGestureIntent[] {
      const out: QuestGestureIntent[] = [];
      observeHead(observation, out);
      if (followLiveHead) {
        const liveYaw = yawFromForward(observation.head?.forward);
        if (observation.head && finiteVec(observation.head.position, 3)) {
          activeFrame = {
            yaw: liveYaw ?? activeFrame.yaw,
            origin: [
              observation.head.position[0],
              observation.head.position[1],
              observation.head.position[2],
            ],
          };
        }
      } else {
        activeFrame = frame;
      }
      stanceFrame = activeFrame;
      const sample = observation.sample;
      const validCapturedNs = sample ? Number.isFinite(sample.capturedNs) : false;
      const monotonicNs =
        sample &&
        validCapturedNs &&
        (generation === null ||
          sample.generation !== generation ||
          sample.capturedNs > lastCapturedNs);
      const safeNs = monotonicNs ? sample.capturedNs : lastCapturedNs;
      if (observation.recentering === true) {
        releaseGuard(out, safeNs);
        resetHands();
        return out;
      }
      if (
        !sample ||
        !validCapturedNs ||
        observation.status !== 'live' ||
        !sample.focused ||
        !sample.actionsReady
      ) {
        releaseGuard(out, safeNs);
        dropContinuity();
        return out;
      }
      if (isSampleStale(sample, observation.nowNs)) {
        releaseGuard(out, lastCapturedNs);
        dropContinuity();
        return out;
      }
      if (
        typeof sample.refEpoch === 'number' &&
        typeof observation.headRefEpoch === 'number' &&
        sample.refEpoch !== observation.headRefEpoch
      ) {
        releaseGuard(out, safeNs);
        resetHands();
        return out;
      }
      const sessionReset =
        generation !== null && (sample.generation !== generation || sample.refEpoch !== refEpoch);
      if (!sessionReset && generation !== null && sample.capturedNs <= lastCapturedNs) {
        releaseGuard(out, lastCapturedNs);
        dropContinuity();
        return out;
      }
      if (sessionReset) {
        releaseGuard(out, sample.generation === generation ? safeNs : lastCapturedNs);
        resetHands();
      }
      generation = sample.generation;
      refEpoch = sample.refEpoch;
      lastCapturedNs = sample.capturedNs;
      if (followLiveHead) stanceFrame = stanceFrameFor(sample, activeFrame, poseSource);
      const wasGuarding = guard;
      const strikes: Extract<QuestGestureIntent, { hand: QuestHand }>[] = [];
      consumeHand('left', sample.left, sample.capturedNs, strikes);
      consumeHand('right', sample.right, sample.capturedNs, strikes);
      consumeGuard(sample.capturedNs, out);
      if (followLiveHead && strikes.length > 0) {
        const keptStrikes: Extract<QuestGestureIntent, { hand: QuestHand }>[] = [];
        for (const strike of strikes) {
          const otherHand: QuestHand = strike.hand === 'left' ? 'right' : 'left';
          const settledPrev = memory[strike.hand].prev;
          const settledForward = settledPrev
            ? Math.max(settledPrev.body.forward, settledPrev.stance.forward)
            : Number.POSITIVE_INFINITY;
          const settledIntoGuard =
            !wasGuarding &&
            memory[strike.hand].speed <= thresholds.settleSpeedMps &&
            inGuardVolume(strike.hand) &&
            inGuardBox(otherHand) &&
            settledForward <= Math.min(thresholds.guardForwardMaxM, 0.36);
          const completed = memory[strike.hand].completedStrike;
          // A punch thrown from a resting guard is a jab, not a guard raise, so
          // it lands for either hand even when it is short or slow and settles
          // back inside the guard box. The suppression keys off the other
          // hand resting in guard, which is true far more often for the hand
          // the player holds steady, so it must never veto a strike that began
          // in the box. A punch that began outside the box is only kept when
          // it was fast or a full-length jab.
          const fastOrFullPunch =
            strike.type === 'punch' &&
            !!completed &&
            (completed.startedInGuard ||
              completed.maxFastForwardStreak >= (thresholds.punchFastCaptures ?? 2) ||
              completed.maxForward >= thresholds.punchForwardM + 0.02);
          // Completed uppercuts that began in guard land. A chin raise that
          // classifies as an uppercut still starts outside the guard box, so it
          // is not a completed strike thrown from guard.
          const keepRealStrike =
            strike.type === 'uppercut' ? completed?.startedInGuard === true : fastOrFullPunch;
          if (settledIntoGuard && !keepRealStrike) {
            const mem = memory[strike.hand];
            mem.armed = true;
            mem.strikeStart = null;
            mem.strikeStartWorld = null;
            mem.strikePeak = null;
            mem.strikePeakWorld = null;
          } else {
            keptStrikes.push(strike);
          }
        }
        if (keptStrikes.length > 0 && guard) {
          releaseGuard(out, sample.capturedNs);
        }
        return out.concat(keptStrikes);
      }
      return out.concat(strikes);
    },
    setFrame(next: QuestBodyFrame): QuestGestureIntent[] {
      const out: QuestGestureIntent[] = [];
      releaseGuard(out, lastCapturedNs);
      frame = resolveFrame(next);
      activeFrame = frame;
      stanceFrame = frame;
      resetHands();
      return out;
    },
    /** Updates calibration frame for intentional camera turning without interrupting active guard or punch tracking. */
    updateFrame(next: QuestBodyFrame) {
      frame = resolveFrame(next);
      activeFrame = frame;
      stanceFrame = frame;
    },
    setThresholds(next: Partial<QuestGestureThresholds>) {
      thresholds = { ...thresholds, ...next };
    },
    snapshot(): QuestGestureSnapshot {
      return { guard, generation, refEpoch, poseSource, head };
    },
  };
}

export type QuestGestureClassifier = ReturnType<typeof createQuestGestureClassifier>;
