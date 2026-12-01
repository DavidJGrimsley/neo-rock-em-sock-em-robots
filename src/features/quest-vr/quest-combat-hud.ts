import { menuFrame, type Calibration, type Vec3 } from './quest-head-rig.ts';
import type { QuestPanelPose } from './quest-menu-compositor.ts';
import type { QuestMenuDrawOp, QuestMenuFonts } from './quest-menu-layout.ts';
import { QUEST_TUNING } from './quest-tuning.ts';

export const QUEST_COMBAT_HUD_TEXTURE = { widthPx: 1280, heightPx: 360 } as const;
export const QUEST_COMBAT_HUD_SIZE = { widthM: 1.28, heightM: 0.36 } as const;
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
}

const COLORS = {
  panelBg: '#d9090d16',
  cardBg: '#e6111827',
  track: '#ff1e293b',
  blueFill: '#ff38bdf8',
  redFill: '#fff97316',
  goldFill: '#fffacc15',
  amberFill: '#fff59e0b',
  greenFill: '#ff22c55e',
  dangerFill: '#ffef4444',
  mutedText: '#cbd5e1',
  paper: '#f8fafc',
  eventPositive: '#e614532d',
  eventWarning: '#e678350f',
  eventDanger: '#e67f1d1d',
  eventInfo: '#e60c4a6e',
  eventNeutral: '#cc0f172a',
  pillBorderBlue: '#ff0284c7',
  pillBorderAmber: '#ffd97706',
  pillBorderRed: '#ffdc2626',
  pillBorderMuted: '#ff334155',
} as const;

function clamp01(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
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

/**
 * Returns the fixed top-of-view OpenXR VIEW-space pose and physical size for
 * the sticky combat HUD. Independent of opponent bearing, yaw turns, room
 * translation, and Horizon system recenter.
 */
export function questCombatHudViewPose(): {
  position: Vec3;
  rotation: [number, number, number];
  pose: QuestPanelPose;
  widthM: number;
  heightM: number;
} {
  const [x, y, z] = QUEST_TUNING.hud.position;
  const pitchDeg = QUEST_TUNING.hud.pitchDeg;
  const halfX = (pitchDeg * Math.PI) / 360;
  return {
    position: [x, y, z],
    rotation: [pitchDeg, 0, 0],
    pose: [x, y, z, Math.sin(halfX), 0, 0, Math.cos(halfX)],
    widthM: QUEST_TUNING.hud.widthM,
    heightM: QUEST_TUNING.hud.heightM,
  };
}

/**
 * Same raised view lock as the compact HUD, with the quad grown downward so
 * Round / Ready / Fight artwork sits below the health bars. The top edge stays put.
 */
export function questCombatHudCueViewPose(): {
  position: Vec3;
  rotation: [number, number, number];
  pose: QuestPanelPose;
  widthM: number;
  heightM: number;
} {
  const base = questCombatHudViewPose();
  const pitch = (base.rotation[0] * Math.PI) / 180;
  const alongLocalY = -0.225;
  const x = base.position[0];
  const y = base.position[1] + alongLocalY * Math.cos(pitch);
  const z = base.position[2] + alongLocalY * Math.sin(pitch);
  const halfX = (base.rotation[0] * Math.PI) / 360;
  return {
    position: [x, y, z],
    rotation: [...base.rotation],
    pose: [x, y, z, Math.sin(halfX), 0, 0, Math.cos(halfX)],
    widthM: base.widthM,
    heightM: 0.72,
  };
}

/** Round / Ready / Fight cue, or a 3-2-1 numeral. Null keeps the generic banner. */
export function questAnnouncementText(hud: QuestCombatHudState): string | null {
  const key = hud.announcement?.key ?? null;
  if (key?.startsWith('round')) {
    const round = Number(key.slice('round'.length));
    if (Number.isFinite(round) && round >= 1) return `Round ${round}`;
  }
  if (key === 'ready') return 'Ready';
  if (key === 'fight') return 'Fight!';
  if (key) return null;
  if (hud.countdownActive && typeof hud.roundNumber === 'number' && hud.roundNumber >= 1) {
    return `Round ${Math.min(5, Math.round(hud.roundNumber))}`;
  }
  if (typeof hud.countdown === 'number' && hud.countdown > 0) {
    const numeral = Math.ceil(hud.countdown);
    if (numeral >= 1 && numeral <= 3) return String(numeral);
  }
  return null;
}

function questCueArtworkPhrase(text: string | null): text is string {
  return text !== null && (text.startsWith('Round ') || text === 'Ready' || text === 'Fight!');
}

function guardLabel(hud: QuestCombatHudState) {
  if (hud.playerGuardState === 'holding') return 'GUARD ACTIVE';
  if (hud.playerGuardState === 'raising') return 'RAISING GUARD';
  if (hud.playerGuardState === 'exhausted') return 'DROP HANDS TO RESET';
  if (hud.playerGuardState === 'lowering') return 'DROPPING GUARD';
  return 'GUARD READY';
}

function evadeBanner(hud: QuestCombatHudState): { text: string; bg: string } {
  switch (hud.evadeStatus) {
    case 'active': {
      const kind = hud.evadeKind === 'weave' ? 'WEAVE' : 'DUCK';
      return {
        text: `EVADING (${kind}) ${hud.evadeRemaining.toFixed(1)}s`,
        bg: COLORS.pillBorderBlue,
      };
    }
    case 'cooldown':
      return {
        text: `DODGE COOLDOWN ${hud.evadeCooldownRemaining.toFixed(1)}s`,
        bg: COLORS.pillBorderAmber,
      };
    case 'recenter-to-rearm':
      return {
        text: 'DODGE EXPIRED — STAND & RE-DIP',
        bg: COLORS.pillBorderAmber,
      };
    case 'oob':
      return {
        text: 'STEP BACK TO RING CENTER',
        bg: COLORS.pillBorderRed,
      };
    case 'unavailable':
      return { text: 'DODGE UNAVAILABLE', bg: COLORS.pillBorderMuted };
    case 'armed':
    default:
      return { text: 'DODGE READY (DUCK OR LEAN)', bg: COLORS.pillBorderMuted };
  }
}

function bannerSpec(hud: QuestCombatHudState): { text: string; bg: string } {
  if (hud.stage === 'finished') {
    if (hud.outcome === 'blue') {
      return { text: 'VICTORY! KNOCKOUT WIN — SELECT READY FOR REMATCH', bg: COLORS.eventPositive };
    }
    if (hud.outcome === 'red') {
      return { text: 'DEFEAT — SELECT READY FOR REMATCH', bg: COLORS.eventDanger };
    }
    return { text: 'DRAW — SELECT READY FOR REMATCH', bg: COLORS.eventInfo };
  }
  if (hud.stage === 'presenting') {
    if (hud.opponentHealth <= 0 && hud.playerHealth > 0) {
      return { text: 'KNOCKOUT! FINISHER LANDED!', bg: COLORS.eventPositive };
    }
    if (hud.playerHealth <= 0 && hud.opponentHealth > 0) {
      return { text: 'KNOCKED OUT!', bg: COLORS.eventDanger };
    }
    return { text: 'DOUBLE KNOCKDOWN!', bg: COLORS.eventInfo };
  }
  if (hud.stage === 'intermission') {
    if (hud.outcome === 'blue') {
      return { text: 'ROUND WON! PREPARE FOR NEXT ROUND', bg: COLORS.eventPositive };
    }
    if (hud.outcome === 'red') {
      return { text: 'ROUND LOST — PREPARE FOR NEXT ROUND', bg: COLORS.eventWarning };
    }
    return { text: 'ROUND OVER — PREPARE FOR NEXT ROUND', bg: COLORS.eventInfo };
  }
  if (hud.stage === 'countdown') {
    return {
      text: 'GET READY — RAISE HANDS TO BLOCK WHEN ROUND STARTS',
      bg: COLORS.eventInfo,
    };
  }
  if (hud.stage === 'paused') {
    return { text: 'MATCH PAUSED — SELECT RESUME', bg: COLORS.eventWarning };
  }
  if (hud.event) {
    const bg =
      hud.event.tone === 'positive'
        ? COLORS.eventPositive
        : hud.event.tone === 'warning'
          ? COLORS.eventWarning
          : hud.event.tone === 'danger'
            ? COLORS.eventDanger
            : COLORS.eventInfo;
    return { text: hud.event.label, bg };
  }
  if (hud.incomingAttack) {
    const atk = hud.incomingAttack.kind === 'uppercut' ? 'UPPERCUT' : 'PUNCH';
    const advice =
      hud.incomingAttack.kind === 'uppercut'
        ? 'STEP BACK OR MOVE SIDEWAYS!'
        : 'RAISE BOTH HANDS TO BLOCK OR DUCK/WEAVE!';
    return {
      text: `INCOMING ${atk} (${hud.incomingAttack.hand}) — ${advice}`,
      bg: COLORS.eventDanger,
    };
  }
  if (hud.telegraphAttack) {
    const atk = hud.telegraphAttack.kind === 'uppercut' ? 'UPPERCUT' : 'STRIKE';
    const advice =
      hud.telegraphAttack.kind === 'uppercut' ? 'MOVE OUT OF REACH!' : 'GUARD OR DODGE!';
    return {
      text: `RED WINDUP: ${atk} (${hud.telegraphAttack.hand}) — ${advice}`,
      bg: COLORS.eventWarning,
    };
  }
  if ((hud.dodgeCounterRemaining ?? 0) > 0) {
    return {
      text: `COUNTER OPENING (${hud.dodgeCounterRemaining!.toFixed(1)}s) — STRIKE NOW FOR BONUS DAMAGE!`,
      bg: COLORS.eventPositive,
    };
  }
  if (hud.playerUppercutReady) {
    return {
      text: `UPPERCUT READY (${hud.playerUppercutWindowRemaining.toFixed(1)}s) — SWING STRAIGHT UP!`,
      bg: COLORS.eventPositive,
    };
  }
  if (!hud.inPunchRange) {
    return {
      text: 'OUT OF RANGE — USE LEFT STICK TO STEP CLOSER',
      bg: COLORS.eventNeutral,
    };
  }
  return {
    text: 'IN RANGE — THROW PUNCHES • RAISE BOTH HANDS TO BLOCK • DUCK/WEAVE',
    bg: COLORS.eventNeutral,
  };
}

/**
 * Builds an OpenXR QuestPanel draw spec for the immersive combat HUD.
 * Stays compact (< 40 ops vs 160 op cap) with high contrast and transparent framing.
 */
export function buildQuestCombatHud(
  hud: QuestCombatHudState,
  fonts: QuestMenuFonts = {},
  art: { cueUri?: string | null; cueAspect?: number | null } = {}
) {
  const { widthPx } = QUEST_COMBAT_HUD_TEXTURE;
  const cueText = questAnnouncementText(hud);
  const showCueArt = questCueArtworkPhrase(cueText) && Boolean(art.cueUri);
  const heightPx = showCueArt ? 960 : QUEST_COMBAT_HUD_TEXTURE.heightPx;
  const bodyFont = fonts.body ?? '';
  const boldFont = fonts.button ?? fonts.body ?? '';

  const ops: QuestMenuDrawOp[] = [];
  const pushRect = (
    x: number,
    y: number,
    width: number,
    height: number,
    color: string,
    radius = 12
  ) => ops.push({ op: 'roundRect', x, y, width, height, radius, color });
  const pushText = (
    text: string,
    x: number,
    y: number,
    size: number,
    color: string,
    opts: { align?: 'left' | 'center'; bold?: boolean; maxWidth?: number; font?: string } = {}
  ) =>
    ops.push({
      op: 'text',
      text,
      x,
      y,
      size,
      color,
      align: opts.align ?? 'left',
      bold: opts.bold ?? false,
      maxWidth: opts.maxWidth ?? widthPx,
      font: opts.font ?? (opts.bold ? boldFont : bodyFont),
    });

  // Health stays in the top 360px. Cue artwork extends the canvas below that, transparent.
  pushRect(0, 0, widthPx, showCueArt ? 360 : heightPx, COLORS.panelBg, 28);

  // Player (Blue) panel — left.
  pushRect(16, 16, 520, 142, COLORS.cardBg, 18);
  const playerPct = clamp01(hud.playerHealth / Math.max(1, hud.playerMaxHealth));
  const staminaPct = clamp01(hud.playerGuardStamina / Math.max(1, hud.playerGuardMaxStamina));
  pushText('YOU (BLUE)', 34, 26, 26, COLORS.blueFill, { bold: true, maxWidth: 260 });
  pushText(`${Math.ceil(hud.playerHealth)} / ${hud.playerMaxHealth}`, 420, 26, 26, COLORS.paper, {
    align: 'center',
    bold: true,
    maxWidth: 160,
  });
  pushRect(34, 62, 484, 24, COLORS.track, 10);
  if (playerPct > 0) {
    pushRect(
      34,
      62,
      Math.max(16, Math.round(484 * playerPct)),
      24,
      playerPct > 0.25 ? COLORS.blueFill : COLORS.dangerFill,
      10
    );
  }
  pushText(
    `GUARD ${Math.round(staminaPct * 100)}% • ${guardLabel(hud)}`,
    34,
    96,
    20,
    COLORS.mutedText,
    {
      bold: true,
      maxWidth: 484,
    }
  );
  pushRect(34, 126, 484, 18, COLORS.track, 8);
  if (staminaPct > 0) {
    const staminaColor =
      hud.playerGuardState === 'exhausted'
        ? COLORS.dangerFill
        : hud.playerGuardState === 'holding'
          ? COLORS.greenFill
          : COLORS.amberFill;
    pushRect(34, 126, Math.max(12, Math.round(484 * staminaPct)), 18, staminaColor, 8);
  }

  // Center Uppercut & Range card.
  pushRect(550, 16, 180, 142, COLORS.cardBg, 18);
  pushText(
    hud.inPunchRange ? 'IN RANGE' : 'STEP CLOSER',
    640,
    28,
    22,
    hud.inPunchRange ? COLORS.greenFill : COLORS.amberFill,
    { align: 'center', bold: true, maxWidth: 164 }
  );
  pushText(
    hud.playerUppercutReady ? 'UPPERCUT' : 'STREAK',
    640,
    64,
    20,
    hud.playerUppercutReady ? COLORS.goldFill : COLORS.mutedText,
    { align: 'center', bold: true, maxWidth: 164 }
  );
  const pipY = 98;
  for (let i = 0; i < 3; i++) {
    const filled = hud.playerUppercutReady || i < hud.playerPunchProgress;
    pushRect(
      582 + i * 42,
      pipY,
      32,
      18,
      filled ? (hud.playerUppercutReady ? COLORS.goldFill : COLORS.blueFill) : COLORS.track,
      6
    );
  }
  pushText(
    hud.playerUppercutReady ? 'READY!' : `${hud.playerPunchProgress} / 3 HITS`,
    640,
    124,
    22,
    hud.playerUppercutReady ? COLORS.goldFill : COLORS.paper,
    { align: 'center', bold: true, maxWidth: 164 }
  );

  // Opponent (Red Mike) panel — right.
  pushRect(744, 16, 520, 142, COLORS.cardBg, 18);
  const oppPct = clamp01(hud.opponentHealth / Math.max(1, hud.opponentMaxHealth));
  pushText('RED MIKE (CPU)', 762, 26, 26, COLORS.redFill, { bold: true, maxWidth: 300 });
  pushText(
    `${Math.ceil(hud.opponentHealth)} / ${hud.opponentMaxHealth}`,
    1168,
    26,
    26,
    COLORS.paper,
    {
      align: 'center',
      bold: true,
      maxWidth: 160,
    }
  );
  pushRect(762, 62, 484, 24, COLORS.track, 10);
  if (oppPct > 0) {
    pushRect(762, 62, Math.max(16, Math.round(484 * oppPct)), 24, COLORS.redFill, 10);
  }
  const oppStatus = hud.incomingAttack
    ? `SWINGING ${hud.incomingAttack.kind.toUpperCase()} (${hud.incomingAttack.hand})`
    : hud.opponentGuardState === 'holding'
      ? 'CPU GUARDING'
      : hud.opponentGuardState === 'exhausted' || hud.opponentMode === 'guard-break'
        ? 'CPU GUARD BROKEN!'
        : hud.opponentMode === 'hit' ||
            hud.opponentMode === 'launch' ||
            hud.opponentMode === 'settling'
          ? 'STAGGERED!'
          : 'CPU READY';
  pushText(oppStatus, 762, 104, 22, hud.incomingAttack ? COLORS.goldFill : COLORS.mutedText, {
    bold: true,
    maxWidth: 484,
  });

  // Action banner. Stylized Round / Ready / Fight art replaces the plain cue text.
  if (showCueArt && art.cueUri) {
    const aspect = art.cueAspect && art.cueAspect > 0 ? art.cueAspect : 4;
    const areaTop = 360;
    const areaHeight = heightPx - areaTop;
    let imageWidth = widthPx - 80;
    let imageHeight = Math.round(imageWidth / aspect);
    if (imageHeight > areaHeight - 48) {
      imageHeight = areaHeight - 48;
      imageWidth = Math.round(imageHeight * aspect);
    }
    ops.push({
      op: 'image',
      uri: art.cueUri,
      x: Math.round((widthPx - imageWidth) / 2),
      y: areaTop + Math.round((areaHeight - imageHeight) / 2),
      width: imageWidth,
      height: imageHeight,
      text: cueText ?? undefined,
    });
  } else if (questCueArtworkPhrase(cueText)) {
    const label = cueText === 'Ready' ? 'Ready!' : cueText;
    pushRect(16, 174, widthPx - 32, 86, COLORS.eventInfo, 16);
    pushText(label, widthPx / 2, 192, 64, COLORS.paper, {
      align: 'center',
      bold: true,
      maxWidth: widthPx - 72,
    });
  } else if (cueText === '1' || cueText === '2' || cueText === '3') {
    pushRect(16, 174, widthPx - 32, 86, COLORS.eventInfo, 16);
    pushText(cueText, widthPx / 2, 186, 72, COLORS.paper, {
      align: 'center',
      bold: true,
      maxWidth: widthPx - 72,
    });
  } else {
    const banner = bannerSpec(hud);
    pushRect(16, 174, widthPx - 32, 86, banner.bg, 16);
    pushText(banner.text, widthPx / 2, 198, 30, COLORS.paper, {
      align: 'center',
      bold: true,
      maxWidth: widthPx - 72,
    });
  }

  // Bottom Dodge & Controls Defense Strip.
  const evade = evadeBanner(hud);
  pushRect(16, 276, 610, 68, evade.bg, 14);
  pushText(evade.text, 321, 294, 24, COLORS.paper, {
    align: 'center',
    bold: true,
    maxWidth: 580,
  });

  const guardBg =
    hud.playerGuardState === 'holding' || hud.playerGuardState === 'raising'
      ? COLORS.greenFill
      : hud.playerGuardState === 'exhausted' || hud.playerMode === 'guard-break'
        ? COLORS.pillBorderRed
        : COLORS.pillBorderMuted;
  pushRect(642, 276, 622, 68, guardBg, 14);
  const blockText =
    hud.playerGuardState === 'holding'
      ? 'BLOCK ACTIVE (BOTH HANDS AT CHIN/CHEST)'
      : hud.playerGuardState === 'exhausted'
        ? 'GUARD BROKEN — LOWER HANDS TO RECOVER'
        : 'RAISE BOTH HANDS TO BLOCK • L-STICK MOVE • A DASH';
  pushText(blockText, 953, 294, 22, COLORS.paper, {
    align: 'center',
    bold: true,
    maxWidth: 590,
  });

  return {
    widthPx,
    heightPx,
    widthM: showCueArt ? QUEST_TUNING.hud.widthM : QUEST_COMBAT_HUD_SIZE.widthM,
    heightM: showCueArt ? 0.72 : QUEST_COMBAT_HUD_SIZE.heightM,
    expanded: showCueArt,
    ops,
  };
}
