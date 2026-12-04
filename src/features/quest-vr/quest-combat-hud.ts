import { menuFrame, type Calibration, type Vec3 } from './quest-head-rig.ts';
import type { QuestPanelPose } from './quest-menu-compositor.ts';
import type { QuestMenuDrawOp, QuestMenuFonts } from './quest-menu-layout.ts';
import type { QuestHudIconKey } from './quest-hud-icons.ts';
import type { QuestTutorialStepId } from './quest-tutorial.ts';

export const QUEST_COMBAT_HUD_TEXTURE = { widthPx: 1600, heightPx: 260 } as const;
export const QUEST_COMBAT_HUD_SIZE = { widthM: 1.44, heightM: 0.234 } as const;
export const QUEST_COMBAT_HUD_DISTANCE_M = 2.2;
export const QUEST_COMBAT_HUD_HEIGHT_M = 0.72;

export type QuestCombatHudEventKind =
  | 'hit'
  | 'uppercut-hit'
  | 'cpu-blocked'
  | 'guard-break'
  | 'took-hit'
  | 'blocked-cpu'
  | 'player-guard-break'
  | 'dodged'
  | 'out-of-range'
  | 'uppercut-not-ready'
  | 'drop-guard'
  | 'recovering';

export interface QuestCombatHudEvent {
  id: number;
  kind: QuestCombatHudEventKind;
  label: string;
  tone: 'positive' | 'warning' | 'danger' | 'info';
}

export type QuestEvadeHudStatus =
  'armed' | 'active' | 'cooldown' | 'recenter-to-rearm' | 'oob' | 'unavailable';

export interface QuestCombatHudState {
  finisherRemaining?: number;
  stage: string;
  outcome: 'blue' | 'red' | 'draw' | null;
  playerHealth: number;
  playerMaxHealth: number;
  playerMode: string;
  playerGuardStamina: number;
  playerGuardMaxStamina: number;
  playerGuardState: string;
  playerGuardHeld: boolean;
  playerPunchProgress: number;
  playerUppercutReady: boolean;
  playerUppercutWindowRemaining: number;
  opponentHealth: number;
  opponentMaxHealth: number;
  opponentGuardState: string;
  opponentMode: string;
  opponentAiState?: string;
  inPunchRange: boolean;
  inUppercutRange: boolean;
  evadeStatus: QuestEvadeHudStatus;
  evadeKind: 'duck' | 'weave' | null;
  evadeRemaining: number;
  evadeCooldownRemaining: number;
  dodgeCounterRemaining?: number;
  incomingAttack: { kind: 'punch' | 'uppercut'; hand: 'L' | 'R' } | null;
  telegraphAttack?: { kind: 'punch' | 'uppercut'; hand: 'L' | 'R'; remaining: number } | null;
  event: QuestCombatHudEvent | null;
  announcement?: { id: string; key: string } | null;
  countdown?: number;
  roundNumber?: number;
  wins?: { blue: number; red: number };
  countdownActive?: boolean;
  playerStaminaExhausted?: boolean;
  opponentGuardStamina?: number;
  opponentGuardMaxStamina?: number;
  opponentStaminaExhausted?: boolean;
  totalRounds?: 1 | 3 | 5;
  fightIndicatorsEnabled?: boolean;
  isTutorial?: boolean;
  tutorialPrompt?: string | null;
  tutorialStepLabel?: string | null;
  tutorialStep?: QuestTutorialStepId | null;
}

function quantizeStep(deg: number, step = 5) {
  if (!Number.isFinite(deg)) return 0;
  return Math.round(deg / step) * step;
}

/**
 * Computes the frame-local combat HUD position and clamped yaw around menuFrame(cal).
 */
export function questCombatHudLocalPose(redBearingOffsetDeg = 0): {
  position: Vec3;
  rotation: [number, number, number];
  clampedOffset: number;
} {
  const clampedOffset = Math.max(-75, Math.min(75, quantizeStep(redBearingOffsetDeg, 5)));
  const alphaRad = (clampedOffset * Math.PI) / 180;
  const dist = QUEST_COMBAT_HUD_DISTANCE_M;
  const lx = -dist * Math.sin(alphaRad);
  const lz = -dist * Math.cos(alphaRad);
  const ly = QUEST_COMBAT_HUD_HEIGHT_M;
  return {
    position: [lx, ly, lz],
    rotation: [0, clampedOffset, 0],
    clampedOffset,
  };
}

/**
 * Computes the comfort-preserving, opponent-aligned HUD pose in OpenXR space.
 * Moves with opponent bearing quantized in 5-degree steps (never head-locked)
 * so the HUD remains clear above Red without inducing locomotion or yaw lag sickness.
 */
export function questCombatHudPose(
  cal: Calibration,
  redBearingOffsetDeg = 0
): { position: Vec3; yaw: number; pose: QuestPanelPose } {
  const frame = menuFrame(cal);
  const local = questCombatHudLocalPose(redBearingOffsetDeg);
  const [lx, ly, lz] = local.position;

  const frameRad = (frame.rotationY * Math.PI) / 180;
  const cos = Math.cos(frameRad);
  const sin = Math.sin(frameRad);
  const position: Vec3 = [
    frame.position[0] + lx * cos + lz * sin,
    frame.position[1] + ly,
    frame.position[2] - lx * sin + lz * cos,
  ];
  const yaw = frame.rotationY + local.clampedOffset;
  const half = (yaw * Math.PI) / 360;
  const pose: QuestPanelPose = [...position, 0, Math.sin(half), 0, Math.cos(half)];
  return { position, yaw, pose };
}

export function questCombatHudViewPose(heightM: number = QUEST_COMBAT_HUD_SIZE.heightM) {
  const pitchDeg = 16;
  const pitch = (pitchDeg * Math.PI) / 180;
  const shift = -(heightM - QUEST_COMBAT_HUD_SIZE.heightM) / 2;
  const position: Vec3 = [0, 0.56 + shift * Math.cos(pitch), -1.8 + shift * Math.sin(pitch)];
  const rotation: [number, number, number] = [pitchDeg, 0, 0];
  const pose: QuestPanelPose = [...position, Math.sin(pitch / 2), 0, 0, Math.cos(pitch / 2)];
  return { position, rotation, pose, widthM: QUEST_COMBAT_HUD_SIZE.widthM, heightM };
}

export function questCombatHudCueViewPose() {
  return questCombatHudViewPose(0.972);
}

export function questAnnouncementText(hud: QuestCombatHudState): string | null {
  if (hud.finisherRemaining && hud.finisherRemaining <= 3) return 'Finish with uppercut';
  const key = hud.announcement?.key;
  if (
    (hud.stage === 'intermission' || hud.stage === 'finished' || key === 'result') &&
    hud.outcome
  ) {
    if (hud.outcome === 'red') return 'You Lost';
    if (hud.outcome === 'draw') return 'Draw';
    const score = (value: number | undefined) => Math.max(0, Math.min(3, Math.round(value ?? 0)));
    return `You Win ${score(hud.wins?.blue)}-${score(hud.wins?.red)}`;
  }
  if (key && /^round[1-5]$/.test(key)) return `Round ${key.slice(5)}`;
  if (key === 'ready') return 'Ready';
  if (key === 'fight') return 'Fight!';
  if (hud.countdownActive && hud.roundNumber)
    return `Round ${Math.max(1, Math.min(5, Math.round(hud.roundNumber)))}`;
  return null;
}

export function buildQuestCombatHud(
  hud: QuestCombatHudState,
  fonts: QuestMenuFonts = {},
  art: {
    cueUri?: string | null;
    cueAspect?: number | null;
    icons?: Partial<Record<QuestHudIconKey, string | null>>;
  } = {}
) {
  const widthPx = 1600;
  const showFightIndicators = Boolean(hud.isTutorial || hud.fightIndicatorsEnabled);
  const cardHeightPx = showFightIndicators ? 480 : 260;
  const cueText = questAnnouncementText(hud);
  const heightPx = cueText !== null ? 1080 : cardHeightPx;
  const heightM = cueText !== null ? 0.972 : showFightIndicators ? 0.432 : 0.234;
  const ops: QuestMenuDrawOp[] = [];
  const rect = (x: number, y: number, width: number, height: number, color: string, radius = 8) =>
    ops.push({ op: 'roundRect', x, y, width, height, color, radius });
  const text = (
    label: string,
    x: number,
    y: number,
    size: number,
    color = '#f8fafc',
    maxWidth = 700
  ) =>
    ops.push({
      op: 'text',
      text: label,
      x,
      y,
      size,
      color,
      align: 'center',
      bold: true,
      maxWidth,
      font: fonts.button ?? fonts.body ?? '',
    });
  const ratio = (value: number, max: number) =>
    Number.isFinite(value / max) ? Math.max(0, Math.min(1, value / max)) : 0;
  const bar = (x: number, y: number, h: number, pct: number, fill: string, track = '#ff1e293b') => {
    rect(x, y, 562, h, track);
    if (pct > 0) rect(x, y, 562 * pct, h, fill);
  };
  const icon = (key: QuestHudIconKey, x: number, y: number, size: number, color: string) => {
    const uri = art.icons?.[key];
    if (uri) ops.push({ op: 'image', uri, x, y, width: size, height: size });
    else rect(x, y, size, size, color);
  };
  const gray = '#ff64748b';
  const green = '#ff22c55e';
  const orange = '#fff97316';
  const red = '#ffef4444';
  const blue = '#ff38bdf8';
  const purple = '#ffa855f7';
  rect(0, 0, widthPx, cardHeightPx, '#d9090d16', 28);
  rect(20, 18, 610, 224, '#e6111827', 18);
  rect(646, 18, 308, 224, '#e6111827', 18);
  rect(970, 18, 610, 224, '#e6111827', 18);
  text('You', 325, 27, 32, blue, 562);
  text('CPU', 1275, 27, 32, red, 562);
  text(
    `Round ${Math.max(1, Math.min(5, Math.round(hud.roundNumber ?? 1)))}`,
    800,
    27,
    32,
    '#f8fafc',
    280
  );
  bar(44, 72, 34, ratio(hud.playerHealth, hud.playerMaxHealth), blue);
  bar(994, 72, 34, ratio(hud.opponentHealth, hud.opponentMaxHealth), red);
  const exhausted = Boolean(hud.playerStaminaExhausted || hud.playerGuardState === 'exhausted');
  bar(
    44,
    118,
    24,
    ratio(hud.playerGuardStamina, hud.playerGuardMaxStamina),
    exhausted ? orange : green,
    exhausted ? '#55f97316' : '#5522c55e'
  );
  const cpuExhausted = Boolean(hud.opponentStaminaExhausted);
  bar(
    994,
    118,
    24,
    ratio(hud.opponentGuardStamina ?? 0, hud.opponentGuardMaxStamina ?? 1),
    cpuExhausted ? orange : green,
    cpuExhausted ? '#55f97316' : '#5522c55e'
  );
  icon(
    hud.inPunchRange ? 'punchGreen' : 'punchGray',
    136,
    162,
    48,
    hud.inPunchRange ? green : gray
  );
  icon(
    hud.playerUppercutReady ? 'uppercutRed' : 'uppercutGray',
    303,
    152,
    44,
    hud.playerUppercutReady ? red : gray
  );
  for (let i = 0; i < 3; i++)
    rect(
      281 + i * 32,
      204,
      24,
      14,
      hud.playerUppercutReady || i < hud.playerPunchProgress ? red : gray,
      3
    );
  const guarded = hud.playerGuardState === 'holding' || hud.playerGuardState === 'raising';
  icon(guarded ? 'shieldPurple' : 'shieldGray', 466, 162, 48, guarded ? purple : gray);
  rect(799, 96, 2, 116, '#ff475569', 0);
  text('You', 722, 87, 23, blue, 140);
  text('CPU', 876, 87, 23, red, 140);
  const rounds = hud.totalRounds ?? 3;
  for (const [center, wins, color] of [
    [722, hud.wins?.blue ?? 0, blue],
    [876, hud.wins?.red ?? 0, red],
  ] as const) {
    for (let i = 0; i < rounds; i++) {
      const top = rounds === 5 && i < 2;
      const count = rounds === 5 ? (top ? 2 : 3) : rounds;
      const index = rounds === 5 && !top ? i - 2 : i;
      const x = center - (count * 24 + (count - 1) * 10) / 2 + index * 34;
      rect(x, rounds === 5 ? (top ? 136 : 170) : 154, 24, 24, i < wins ? color : '#ff334155', 3);
    }
  }
  if (showFightIndicators) {
    rect(20, 272, 1560, 92, '#cc0f172a', 16);
    const tutorial = [hud.tutorialStepLabel, hud.tutorialPrompt].filter(Boolean).join(' \u2022 ');
    const cue =
      hud.isTutorial && tutorial
        ? tutorial
        : hud.incomingAttack
          ? 'INCOMING ATTACK'
          : hud.telegraphAttack
            ? 'WATCH THE WINDUP'
            : hud.playerUppercutReady
              ? 'UPPERCUT READY'
              : hud.inPunchRange
                ? 'IN RANGE'
                : 'STEP CLOSER';
    text(cue, 800, 300, 28, '#f8fafc', 1500);
    rect(20, 380, 770, 82, '#ff334155', 14);
    rect(810, 380, 770, 82, '#ff334155', 14);
    const dodge =
      hud.evadeStatus === 'active'
        ? 'EVADING'
        : hud.evadeStatus === 'cooldown'
          ? 'DODGE COOLDOWN'
          : hud.evadeStatus === 'oob'
            ? 'RETURN TO CENTER'
            : hud.evadeStatus === 'recenter-to-rearm'
              ? 'RESET DODGE'
              : hud.evadeStatus === 'unavailable'
                ? 'DODGE UNAVAILABLE'
                : 'DODGE READY';
    text(dodge, 405, 405, 26, '#f8fafc', 730);
    text(
      exhausted ? 'STAMINA RECHARGING' : guarded ? 'GUARD UP' : 'DASH READY (A)',
      1195,
      405,
      26,
      '#f8fafc',
      730
    );
  }
  if (cueText !== null) {
    const top = cardHeightPx;
    if (art.cueUri) {
      const aspect = art.cueAspect && art.cueAspect > 0 ? art.cueAspect : 4;
      const h = Math.min(heightPx - top - 48, (widthPx - 80) / aspect);
      const w = h * aspect;
      ops.push({
        op: 'image',
        uri: art.cueUri,
        x: (widthPx - w) / 2,
        y: top + (heightPx - top - h) / 2,
        width: w,
        height: h,
        text: cueText,
      });
    } else text(cueText, 800, top + (heightPx - top) / 2 - 48, 96, '#f8fafc', 1500);
  }
  return {
    widthPx,
    heightPx,
    widthM: QUEST_COMBAT_HUD_SIZE.widthM,
    heightM,
    expanded: cueText !== null,
    ops,
  };
}
