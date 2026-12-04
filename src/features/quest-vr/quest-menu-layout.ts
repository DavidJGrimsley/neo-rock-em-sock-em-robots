import {
  DEFAULT_QUEST_SETTINGS,
  normalizeQuestCpuDifficulty,
  type QuestCpuDifficulty,
  type QuestUserSettings,
} from './quest-tuning.ts';

// Pixel rectangles and metre frames are the same buttons. The headset menu
// card layer (quest-menu-compositor.ts) draws a compact padded button card
// with Android Canvas, while a separate transparent title overlay floats
// above the opponent robot head in the ring (and above the card on the initial
// menu). Invisible controller hit targets use the metre frames. Y is up in
// metres and down in pixels.

export const QUEST_MENU_TEXTURE = { widthPx: 1216, heightPx: 432 } as const;
export const QUEST_MENU_SIZE = { widthM: 0.95, heightM: 0.3375 } as const;
export const QUEST_MENU_TEXT_LINES_MAX = 4;
export const QUEST_MENU_TEXT_LINE_STEP_PX = 48;
export const QUEST_MENU_MESSAGE_BASE_EXTRA_PX = 48;
export const QUEST_MENU_ALERT_TEXTURE = { widthPx: 1216, heightPx: 672 } as const;
export const QUEST_MENU_ALERT_SIZE = { widthM: 0.95, heightM: 0.525 } as const;
export const QUEST_MENU_ALERT_EXTRA_PX =
  QUEST_MENU_ALERT_TEXTURE.heightPx - QUEST_MENU_TEXTURE.heightPx;
export const QUEST_MENU_ALERT_SHIFT_M =
  (QUEST_MENU_ALERT_SIZE.heightM - QUEST_MENU_SIZE.heightM) / 2;
export const QUEST_MENU_CARD_RADIUS_PX = 44;

export type QuestMenuMessages = boolean | number;

/** Normalizes a boolean flag or wrapped line count to [0, QUEST_MENU_TEXT_LINES_MAX]. */
export function resolveQuestMenuLineCount(messages: QuestMenuMessages = false): number {
  if (typeof messages === 'boolean') return messages ? QUEST_MENU_TEXT_LINES_MAX : 0;
  if (!Number.isFinite(messages) || messages <= 0) return 0;
  return Math.min(QUEST_MENU_TEXT_LINES_MAX, Math.floor(messages));
}

export function questMenuCardExtraPx(messages: QuestMenuMessages = false): number {
  const lineCount = resolveQuestMenuLineCount(messages);
  return lineCount > 0
    ? lineCount * QUEST_MENU_TEXT_LINE_STEP_PX + QUEST_MENU_MESSAGE_BASE_EXTRA_PX
    : 0;
}

export function questMenuCardExtraM(messages: QuestMenuMessages = false): number {
  return (questMenuCardExtraPx(messages) / QUEST_MENU_TEXTURE.widthPx) * QUEST_MENU_SIZE.widthM;
}

export function questMenuCardShiftM(messages: QuestMenuMessages = false): number {
  return questMenuCardExtraM(messages) / 2;
}

/**
 * Computes the vertical offset (m) for the floating title overlay above cards that share the main anchor.
 * Raising by the full card growth keeps the title clear of the card's rising top edge.
 */
export function questMenuTitleShiftM(
  page: QuestMenuPage,
  messages: QuestMenuMessages = false
): number {
  if (page === 'ring') return 0;
  return questMenuCardExtraM(messages);
}

export const QUEST_TITLE_TEXTURE = { widthPx: 1024, heightPx: 400 } as const;
export const QUEST_TITLE_SIZE = {
  menu: { widthM: 0.96, heightM: 0.375 },
  ring: { widthM: 1.2, heightM: 0.46875 },
  pause: { widthM: 0.96, heightM: 0.375 },
  settings: { widthM: 0.96, heightM: 0.375 },
  result: { widthM: 0.9, heightM: 0.22 },
} as const;

// Child of menuFrame(cal). Default calibration is the identity, so these metres
// match OpenXR LOCAL at eye height y = 0. Art and hit targets share this node.
// - menu: compact button card 1.50 m ahead, 6.8 deg below eye level.
// - ring: compact button card 1.35 m ahead, 30 deg down; opponent robot stays clear above.
// - pause: centered comfortably ahead of the current pause frame.
export const QUEST_MENU_POSE = {
  menu: {
    position: [0, -0.18, -1.5] as [number, number, number],
    rotation: [0, 0, 0] as [number, number, number],
  },
  ring: {
    position: [0, -0.78, -1.35] as [number, number, number],
    rotation: [0, 0, 0] as [number, number, number],
  },
  pause: {
    position: [0, -0.18, -1.5] as [number, number, number],
    rotation: [0, 0, 0] as [number, number, number],
  },
  settings: {
    position: [0, -0.18, -1.5] as [number, number, number],
    rotation: [0, 0, 0] as [number, number, number],
  },
  result: {
    position: [0, -0.18, -1.5] as [number, number, number],
    rotation: [0, 0, 0] as [number, number, number],
  },
};

// Floating transparent branded title poses in menuFrame(cal):
// - menu: above the compact button card (and above any expanded alert card), well below sky diagnostics.
// - ring: floating above the opponent robot head (+13.5..+22.8 deg vs robot top +11.4 deg and sky diag +29.3 deg).
// - pause: matches menu position above the Pause button card.
export const QUEST_TITLE_POSE = {
  menu: {
    position: [0, 0.22, -1.5] as [number, number, number],
    rotation: [0, 0, 0] as [number, number, number],
  },
  ring: {
    position: [0, 0.86, -2.6] as [number, number, number],
    rotation: [0, 0, 0] as [number, number, number],
  },
  pause: {
    position: [0, 0.22, -1.5] as [number, number, number],
    rotation: [0, 0, 0] as [number, number, number],
  },
  settings: {
    position: [0, 0.22, -1.5] as [number, number, number],
    rotation: [0, 0, 0] as [number, number, number],
  },
  result: {
    position: [0, 0.14, -1.5] as [number, number, number],
    rotation: [0, 0, 0] as [number, number, number],
  },
};

export const QUEST_OPTIONS_TEXTURE = { widthPx: 960, heightPx: 640 } as const;
export const QUEST_OPTIONS_SIZE = { widthM: 0.75, heightM: 0.5 } as const;
// Right of the main card, yawed inward. Ring stays low so the opponent at [0, y, -2.6] stays clear.
export const QUEST_OPTIONS_POSE = {
  menu: {
    position: [0.94, -0.18, -1.32] as [number, number, number],
    rotation: [0, -24, 0] as [number, number, number],
  },
  ring: {
    position: [0.92, -0.72, -1.2] as [number, number, number],
    rotation: [0, -24, 0] as [number, number, number],
  },
} as const;

export const QUEST_MENU_ACTIONS = [
  'solo',
  'tutorial',
  'ready',
  'back',
  'exit',
  'posture',
  'resume',
  'settings',
  'music-volume',
  'sfx-volume',
  'damage-tint',
  'turn-mode',
  'movement-mode',
  'pause-done',
  'rounds-1',
  'rounds-3',
  'rounds-5',
  'cpu-easy',
  'cpu-normal',
  'cpu-hard',
  'fight-indicators',
] as const;
export type QuestMenuAction = (typeof QUEST_MENU_ACTIONS)[number];
export type QuestMenuPage = 'menu' | 'ring' | 'pause' | 'settings' | 'result';
export type QuestMenuPosture = 'standing' | 'seated';

const INK = '#09090b';
const PAPER = '#f8fafc';
const MUTED_PAPER = '#e2e8f0';
const PRIMARY = '#60a5fa';
const SECONDARY = '#a78bfa';
const SELECTED = '#075985';
const DANGER = '#d99a9a';
const CARD = '#0f172a';
const DIVIDER = '#334155';

// Aspect ratios of the transparent PNGs in assets/arena/ui/quest-lettering/,
// rasterized from the iOS ArenaDisplayText SVGs (lettering.json).
const TITLE_ASPECT = {
  neo: 360 / 132,
  rock: 1594 / 212,
  robots: 620 / 216,
} as const;

export interface QuestMenuButton {
  action: QuestMenuAction;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  enabled?: boolean;
}

export interface QuestMenuDrawOp {
  op: 'roundRect' | 'text' | 'image';
  x: number;
  /** Top of the text em box; QuestPanel adds the font ascent to reach the baseline. */
  y: number;
  /**
   * Optional vertical centre for button labels. QuestPanel places the baseline so the
   * cap height straddles this line, which visually centres the glyphs in the button.
   * `y` stays as the em-box fallback for renderers that predate this field.
   */
  centerY?: number;
  width?: number;
  height?: number;
  radius?: number;
  color?: string;
  uri?: string;
  text?: string;
  size?: number;
  align?: 'left' | 'center';
  bold?: boolean;
  font?: string;
  maxWidth?: number;
}

export interface QuestMenuModel {
  page: QuestMenuPage;
  hasMessages: boolean;
  lineCount: number;
  widthPx: number;
  heightPx: number;
  widthM: number;
  heightM: number;
  buttons: QuestMenuButton[];
  ops: QuestMenuDrawOp[];
  specKey: string;
}

export interface QuestMenuTitleModel {
  widthPx: number;
  heightPx: number;
  ops: QuestMenuDrawOp[];
  specKey: string;
}

export interface QuestMenuFonts {
  body?: string | null;
  button?: string | null;
}

export interface QuestMenuTitles {
  neo?: string | null;
  rock?: string | null;
  robots?: string | null;
}

export interface QuestMenuBuildOptions {
  hover?: QuestMenuAction | null;
  acknowledged?: boolean;
  posture?: QuestMenuPosture;
  fonts?: QuestMenuFonts;
  titles?: QuestMenuTitles;
  settings?: QuestUserSettings;
  canRematch?: boolean;
}

export interface QuestOptionsModel {
  widthPx: number;
  heightPx: number;
  widthM: number;
  heightM: number;
  buttons: QuestMenuButton[];
  ops: QuestMenuDrawOp[];
  specKey: string;
}

type QuestOptionFields = {
  rounds: 1 | 3 | 5;
  fightIndicatorsEnabled: boolean;
  cpuDifficulty: QuestCpuDifficulty;
};

/** Lane 1 may not have landed rounds / fightIndicatorsEnabled yet. */
export function readQuestOptionFields(settings?: QuestUserSettings | null): QuestOptionFields {
  const extra = (settings ?? {}) as {
    rounds?: 1 | 3 | 5;
    fightIndicatorsEnabled?: boolean;
    cpuDifficulty?: unknown;
  };
  const rounds: 1 | 3 | 5 = extra.rounds === 1 || extra.rounds === 5 ? extra.rounds : 3;
  return {
    rounds,
    fightIndicatorsEnabled: extra.fightIndicatorsEnabled === true,
    cpuDifficulty: normalizeQuestCpuDifficulty(extra.cpuDifficulty),
  };
}

const cardPaddingX = 48;
const cardPaddingY = 48;
const buttonWidth = 520;
const buttonHeight = 156;
const buttonGap = 80;
const rowGap = 24;

function buttonRowsY(messages: QuestMenuMessages = false) {
  const offset = questMenuCardExtraPx(messages);
  const topRowY = cardPaddingY + offset;
  const bottomRowY = topRowY + buttonHeight + rowGap;
  return { topRowY, bottomRowY };
}

function placeRow(
  items: { action: QuestMenuAction; label: string; enabled?: boolean }[],
  y: number
): QuestMenuButton[] {
  const gap = items.length >= 3 ? 28 : buttonGap;
  const width =
    items.length >= 3
      ? Math.floor(
          (QUEST_MENU_TEXTURE.widthPx - cardPaddingX * 2 - (items.length - 1) * gap) / items.length
        )
      : buttonWidth;
  const total = items.length * width + (items.length - 1) * gap;
  let x = Math.round((QUEST_MENU_TEXTURE.widthPx - total) / 2);
  return items.map((item) => {
    const button: QuestMenuButton = {
      action: item.action,
      label: item.label,
      x,
      y,
      width,
      height: buttonHeight,
    };
    if (item.enabled === false) button.enabled = false;
    x += width + gap;
    return button;
  });
}

function resolveButtonArgs(
  arg:
    | boolean
    | QuestMenuPosture
    | {
        acknowledged?: boolean;
        posture?: QuestMenuPosture;
        hasMessages?: QuestMenuMessages;
        settings?: QuestUserSettings;
        canRematch?: boolean;
      } = false,
  postureArg?: QuestMenuPosture
): {
  acknowledged: boolean;
  posture: QuestMenuPosture;
  hasMessages: number;
  settings?: QuestUserSettings;
  canRematch?: boolean;
} {
  if (typeof arg === 'boolean') {
    return {
      acknowledged: arg,
      posture: postureArg ?? 'standing',
      hasMessages: 0,
    };
  }
  if (arg === 'standing' || arg === 'seated') {
    return { acknowledged: false, posture: arg, hasMessages: 0 };
  }
  return {
    acknowledged: arg.acknowledged === true,
    posture: arg.posture ?? postureArg ?? 'standing',
    hasMessages: resolveQuestMenuLineCount(arg.hasMessages ?? false),
    settings: arg.settings,
    canRematch: arg.canRematch,
  };
}

export function questMenuCardMetrics(messages: QuestMenuMessages = false) {
  const lineCount = resolveQuestMenuLineCount(messages);
  const extraPx = questMenuCardExtraPx(lineCount);
  const extraM = questMenuCardExtraM(lineCount);
  return {
    widthPx: QUEST_MENU_TEXTURE.widthPx,
    heightPx: QUEST_MENU_TEXTURE.heightPx + extraPx,
    widthM: QUEST_MENU_SIZE.widthM,
    heightM: QUEST_MENU_SIZE.heightM + extraM,
  };
}

export function questMenuButtons(
  page: QuestMenuPage,
  acknowledgedOrOptions:
    | boolean
    | QuestMenuPosture
    | {
        acknowledged?: boolean;
        posture?: QuestMenuPosture;
        hasMessages?: QuestMenuMessages;
        settings?: QuestUserSettings;
        canRematch?: boolean;
      } = false,
  postureArg?: QuestMenuPosture
): QuestMenuButton[] {
  const {
    acknowledged,
    hasMessages,
    settings = DEFAULT_QUEST_SETTINGS,
    canRematch,
  } = resolveButtonArgs(acknowledgedOrOptions, postureArg);
  const fightIndicators = readQuestOptionFields(settings).fightIndicatorsEnabled;
  const items: { action: QuestMenuAction; label: string; enabled?: boolean }[] =
    page === 'settings'
      ? [
          { action: 'music-volume', label: `Music ${Math.round(settings.musicVolume * 100)}%` },
          { action: 'sfx-volume', label: `Effects ${Math.round(settings.sfxVolume * 100)}%` },
          { action: 'damage-tint', label: settings.damageTintEnabled ? 'Tint on' : 'Tint off' },
          {
            action: 'turn-mode',
            label: settings.turnMode === 'snap' ? 'Snap turn' : 'Smooth turn',
          },
          {
            action: 'movement-mode',
            label:
              settings.movementMode === 'opponent-relative' ? 'Opponent-relative' : 'View-relative',
          },
          {
            action: 'fight-indicators',
            label: fightIndicators ? 'Indicators: On' : 'Indicators: Off',
          },
          { action: 'pause-done', label: 'Done' },
        ]
      : page === 'menu'
        ? [
            { action: 'solo' as const, label: 'Solo' },
            { action: 'tutorial' as const, label: 'Tutorial' },
            { action: 'exit' as const, label: 'Exit' },
          ]
        : page === 'pause'
          ? [
              { action: 'resume' as const, label: 'Resume' },
              { action: 'back' as const, label: 'Menu' },
              { action: 'settings' as const, label: 'Options' },
            ]
          : page === 'result'
            ? [
                { action: 'ready' as const, label: 'Rematch', enabled: canRematch !== false },
                { action: 'back' as const, label: 'Menu' },
              ]
            : [
                { action: 'ready' as const, label: acknowledged ? 'Set' : 'Ready' },
                { action: 'back' as const, label: 'Back' },
              ];
  // Settings is 4 + 3 so seven labels stay inside the 1216×432 card.
  const topCount = page === 'settings' ? 4 : 2;
  const { topRowY, bottomRowY } = buttonRowsY(hasMessages);
  if (page === 'ring' || page === 'result') {
    return placeRow(items, (topRowY + bottomRowY) / 2);
  }
  return [
    ...placeRow(items.slice(0, topCount), topRowY),
    ...placeRow(items.slice(topCount), bottomRowY),
  ];
}

export function questMenuButtonFrame(
  button: QuestMenuButton,
  hasMessages: QuestMenuMessages = false
) {
  const { widthPx, heightPx, widthM, heightM } = questMenuCardMetrics(hasMessages);
  return {
    position: [
      ((button.x + button.width / 2) / widthPx - 0.5) * widthM,
      (0.5 - (button.y + button.height / 2) / heightPx) * heightM,
      0.012,
    ] as [number, number, number],
    width: (button.width / widthPx) * widthM,
    height: (button.height / heightPx) * heightM,
  };
}

export function questMenuHit(
  page: QuestMenuPage,
  localX: number,
  localY: number,
  acknowledgedOrOptions:
    | boolean
    | QuestMenuPosture
    | {
        acknowledged?: boolean;
        posture?: QuestMenuPosture;
        hasMessages?: QuestMenuMessages;
      } = false,
  postureArg?: QuestMenuPosture
): QuestMenuAction | null {
  const resolved = resolveButtonArgs(acknowledgedOrOptions, postureArg);
  const { widthPx, heightPx, widthM, heightM } = questMenuCardMetrics(resolved.hasMessages);
  const px = (localX / widthM + 0.5) * widthPx;
  const py = (0.5 - localY / heightM) * heightPx;
  for (const button of questMenuButtons(page, resolved)) {
    if (
      px >= button.x &&
      px < button.x + button.width &&
      py >= button.y &&
      py < button.y + button.height
    )
      return button.action;
  }
  return null;
}

const OPTIONS_PAD_X = 40;
const OPTIONS_ROW_H = 108;
const OPTIONS_ROW_Y = [96, 216, 336, 456] as const;
const OPTIONS_FULL_W = QUEST_OPTIONS_TEXTURE.widthPx - OPTIONS_PAD_X * 2;
const OPTIONS_LABEL_W = 176;
const OPTIONS_CHIP_GAP = 16;

function optionChips(
  choices: { action: QuestMenuAction; label: string }[],
  row: number
): QuestMenuButton[] {
  const chipW = Math.floor(
    (OPTIONS_FULL_W - OPTIONS_LABEL_W - OPTIONS_CHIP_GAP * choices.length) / choices.length
  );
  let x = OPTIONS_PAD_X + OPTIONS_LABEL_W + OPTIONS_CHIP_GAP;
  return choices.map((choice) => {
    const button: QuestMenuButton = {
      action: choice.action,
      label: choice.label,
      x,
      y: OPTIONS_ROW_Y[row],
      width: chipW,
      height: OPTIONS_ROW_H,
    };
    x += chipW + OPTIONS_CHIP_GAP;
    return button;
  });
}

export function questOptionsButtons(
  options: { posture?: QuestMenuPosture; settings?: QuestUserSettings } = {}
): QuestMenuButton[] {
  const posture = options.posture ?? 'standing';
  const { fightIndicatorsEnabled } = readQuestOptionFields(options.settings);
  return [
    {
      action: 'posture',
      label: posture === 'seated' ? 'Mode: Seated' : 'Mode: Standing',
      x: OPTIONS_PAD_X,
      y: OPTIONS_ROW_Y[0],
      width: OPTIONS_FULL_W,
      height: OPTIONS_ROW_H,
    },
    ...optionChips(
      [
        { action: 'rounds-1', label: '1' },
        { action: 'rounds-3', label: '3' },
        { action: 'rounds-5', label: '5' },
      ],
      1
    ),
    ...optionChips(
      [
        { action: 'cpu-easy', label: 'Easy' },
        { action: 'cpu-normal', label: 'Normal' },
        { action: 'cpu-hard', label: 'Hard' },
      ],
      2
    ),
    {
      action: 'fight-indicators',
      label: fightIndicatorsEnabled ? 'Indicators: On' : 'Indicators: Off',
      x: OPTIONS_PAD_X,
      y: OPTIONS_ROW_Y[3],
      width: OPTIONS_FULL_W,
      height: OPTIONS_ROW_H,
    },
  ];
}

export function questOptionsButtonFrame(button: QuestMenuButton) {
  const { widthPx, heightPx } = QUEST_OPTIONS_TEXTURE;
  const { widthM, heightM } = QUEST_OPTIONS_SIZE;
  return {
    position: [
      ((button.x + button.width / 2) / widthPx - 0.5) * widthM,
      (0.5 - (button.y + button.height / 2) / heightPx) * heightM,
      0.012,
    ] as [number, number, number],
    width: (button.width / widthPx) * widthM,
    height: (button.height / heightPx) * heightM,
  };
}

export function questOptionsHit(
  localX: number,
  localY: number,
  options: { posture?: QuestMenuPosture; settings?: QuestUserSettings } = {}
): QuestMenuAction | null {
  const { widthPx, heightPx } = QUEST_OPTIONS_TEXTURE;
  const { widthM, heightM } = QUEST_OPTIONS_SIZE;
  const px = (localX / widthM + 0.5) * widthPx;
  const py = (0.5 - localY / heightM) * heightPx;
  for (const button of questOptionsButtons(options)) {
    if (
      px >= button.x &&
      px < button.x + button.width &&
      py >= button.y &&
      py < button.y + button.height
    )
      return button.action;
  }
  return null;
}

function optionsButtonColors(
  button: QuestMenuButton,
  hovered: boolean,
  rounds: 1 | 3 | 5,
  fightIndicatorsEnabled: boolean,
  cpuDifficulty: QuestCpuDifficulty
) {
  const selectedRound = button.action === `rounds-${rounds}`;
  const selectedIndicators = button.action === 'fight-indicators' && fightIndicatorsEnabled;
  const selectedCpu = button.action === `cpu-${cpuDifficulty}`;
  if (selectedRound || selectedIndicators || selectedCpu) {
    return { fill: hovered ? '#0369a1' : SELECTED, text: PAPER };
  }
  if (button.action === 'posture' || button.action === 'fight-indicators') {
    return { fill: hovered ? '#475569' : '#334155', text: PAPER };
  }
  return { fill: hovered ? '#334155' : '#1e293b', text: PAPER };
}

export function buildQuestOptionsPanel(
  options: {
    posture?: QuestMenuPosture;
    settings?: QuestUserSettings;
    hover?: QuestMenuAction | null;
    fonts?: QuestMenuFonts;
  } = {}
): QuestOptionsModel {
  const posture = options.posture ?? 'standing';
  const fields = readQuestOptionFields(options.settings);
  const font = options.fonts?.button ?? options.fonts?.body;
  const { widthPx, heightPx } = QUEST_OPTIONS_TEXTURE;
  const { widthM, heightM } = QUEST_OPTIONS_SIZE;
  const buttons = questOptionsButtons({ posture, settings: options.settings });
  const ops: QuestMenuDrawOp[] = [
    {
      op: 'roundRect',
      x: 0,
      y: 0,
      width: widthPx,
      height: heightPx,
      radius: QUEST_MENU_CARD_RADIUS_PX,
      color: CARD,
    },
    {
      op: 'text',
      text: 'Options',
      x: widthPx / 2,
      y: 28,
      size: 48,
      color: PAPER,
      align: 'center',
      bold: true,
      ...(font ? { font } : {}),
      maxWidth: OPTIONS_FULL_W,
    },
    {
      op: 'roundRect',
      x: OPTIONS_PAD_X,
      y: 80,
      width: OPTIONS_FULL_W,
      height: 4,
      radius: 2,
      color: DIVIDER,
    },
    {
      op: 'text',
      text: 'Rounds',
      x: OPTIONS_PAD_X,
      y: OPTIONS_ROW_Y[1] + (OPTIONS_ROW_H - 40) / 2,
      centerY: OPTIONS_ROW_Y[1] + OPTIONS_ROW_H / 2,
      size: 40,
      color: PAPER,
      align: 'left',
      bold: true,
      ...(font ? { font } : {}),
      maxWidth: 168,
    },
    {
      op: 'text',
      text: 'CPU',
      x: OPTIONS_PAD_X,
      y: OPTIONS_ROW_Y[2] + (OPTIONS_ROW_H - 40) / 2,
      centerY: OPTIONS_ROW_Y[2] + OPTIONS_ROW_H / 2,
      size: 40,
      color: PAPER,
      align: 'left',
      bold: true,
      ...(font ? { font } : {}),
      maxWidth: 168,
    },
  ];
  for (const button of buttons) {
    const colors = optionsButtonColors(
      button,
      options.hover === button.action,
      fields.rounds,
      fields.fightIndicatorsEnabled,
      fields.cpuDifficulty
    );
    const size = button.action.startsWith('rounds-') ? 48 : 40;
    ops.push({
      op: 'roundRect',
      x: button.x,
      y: button.y,
      width: button.width,
      height: button.height,
      radius: 32,
      color: colors.fill,
    });
    ops.push({
      op: 'text',
      text: button.label,
      x: button.x + button.width / 2,
      y: button.y + (button.height - size) / 2,
      centerY: button.y + button.height / 2,
      size,
      color: colors.text,
      align: 'center',
      bold: true,
      ...(font ? { font } : {}),
      maxWidth: button.width - 32,
    });
  }
  return {
    widthPx,
    heightPx,
    widthM,
    heightM,
    buttons,
    ops,
    specKey: JSON.stringify({ width: widthPx, height: heightPx, ops }),
  };
}

export function wrapMenuLine(text: string, maxChars = 48): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (next.length > maxChars && current) {
      lines.push(current);
      current = word;
    } else current = next;
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

function buttonColors(action: QuestMenuAction, hovered: boolean, acknowledged: boolean) {
  if (action === 'exit') return { fill: hovered ? '#e6b2b2' : DANGER, text: INK };
  if (action === 'back') return { fill: hovered ? '#334155' : '#1e293b', text: PAPER };
  if (action === 'posture') {
    return { fill: hovered ? '#475569' : '#334155', text: PAPER };
  }
  if (action === 'ready' && acknowledged) {
    return { fill: hovered ? '#0369a1' : SELECTED, text: PAPER };
  }
  return { fill: hovered ? '#93c5fd' : PRIMARY, text: INK };
}

/** Arena Noto Sans Semibold "Opponent-relative" is 286px at 32px, which fits a 354px settings button. */
function buttonLabelMetrics(button: QuestMenuButton) {
  const narrow = button.width < 400;
  const size = narrow ? 32 : 54;
  const maxWidth = button.width - (narrow ? 24 : 64);
  return { size, maxWidth };
}

function pushButton(
  ops: QuestMenuDrawOp[],
  button: QuestMenuButton,
  hovered: boolean,
  acknowledged: boolean,
  font?: string | null
) {
  const colors =
    button.enabled === false
      ? { fill: '#334155', text: '#64748b' }
      : buttonColors(button.action, hovered, acknowledged);
  const inset = button.action === 'back' ? 6 : 0;
  if (inset > 0) {
    ops.push({
      op: 'roundRect',
      x: button.x,
      y: button.y,
      width: button.width,
      height: button.height,
      radius: 36,
      color: '#94a3b8',
    });
    ops.push({
      op: 'roundRect',
      x: button.x + inset,
      y: button.y + inset,
      width: button.width - inset * 2,
      height: button.height - inset * 2,
      radius: 30,
      color: colors.fill,
    });
  } else {
    ops.push({
      op: 'roundRect',
      x: button.x,
      y: button.y,
      width: button.width,
      height: button.height,
      radius: 36,
      color: colors.fill,
    });
  }
  const { size, maxWidth } = buttonLabelMetrics(button);
  ops.push({
    op: 'text',
    text: button.label,
    x: button.x + button.width / 2,
    y: button.y + (button.height - size) / 2,
    centerY: button.y + button.height / 2,
    size,
    color: colors.text,
    align: 'center',
    bold: true,
    ...(font ? { font } : {}),
    maxWidth,
  });
}

/**
 * Transparent branded title overlay (`Neo` / `Rock 'Em Sock 'Em` / `Robots`),
 * rendered onto an ARGB_8888 quad without any card background.
 */
export function buildQuestMenuTitle(
  options: { titles?: QuestMenuTitles; fonts?: QuestMenuFonts } = {}
): QuestMenuTitleModel {
  const rockWidth = 960;
  const rockHeight = Math.round(rockWidth / TITLE_ASPECT.rock);
  const neoHeight = Math.round(rockHeight * 0.7);
  const neoWidth = Math.round(neoHeight * TITLE_ASPECT.neo);
  const robotsHeight = rockHeight;
  const robotsWidth = Math.round(robotsHeight * TITLE_ASPECT.robots);
  const gap = 8;
  const totalHeight = neoHeight + gap + rockHeight + gap + robotsHeight;
  const center = QUEST_TITLE_TEXTURE.widthPx / 2;
  const titleFont = options.fonts?.button ?? options.fonts?.body ?? undefined;
  const useImages = Boolean(options.titles?.neo && options.titles?.rock && options.titles?.robots);
  const ops: QuestMenuDrawOp[] = [];
  let y = Math.round((QUEST_TITLE_TEXTURE.heightPx - totalHeight) / 2);

  const place = (
    uri: string | null | undefined,
    text: string,
    width: number,
    height: number,
    color: string,
    textSize: number
  ) => {
    if (useImages && uri) {
      ops.push({
        op: 'image',
        uri,
        x: Math.round(center - width / 2),
        y,
        width,
        height,
        text,
        size: textSize,
        color,
        ...(titleFont ? { font: titleFont } : {}),
        maxWidth: QUEST_TITLE_TEXTURE.widthPx - 48,
      });
    } else {
      ops.push({
        op: 'text',
        text,
        x: center,
        y: y + Math.max(0, Math.round((height - textSize) / 2)),
        size: textSize,
        color,
        align: 'center',
        bold: true,
        ...(titleFont ? { font: titleFont } : {}),
        maxWidth: QUEST_TITLE_TEXTURE.widthPx - 48,
      });
    }
    y += height + gap;
  };

  place(options.titles?.neo, 'Neo', neoWidth, neoHeight, SECONDARY, 56);
  place(options.titles?.rock, "Rock 'Em Sock 'Em", rockWidth, rockHeight, PRIMARY, 76);
  place(options.titles?.robots, 'Robots', robotsWidth, robotsHeight, PRIMARY, 76);

  return {
    widthPx: QUEST_TITLE_TEXTURE.widthPx,
    heightPx: QUEST_TITLE_TEXTURE.heightPx,
    ops,
    specKey: JSON.stringify({
      width: QUEST_TITLE_TEXTURE.widthPx,
      height: QUEST_TITLE_TEXTURE.heightPx,
      ops,
    }),
  };
}

export function wrapQuestMenuLines(lines: readonly string[]): string[] {
  return lines
    .flatMap((line) => line.split(/\r?\n/))
    .map((line) => line.trim())
    .filter(Boolean)
    .flatMap((line) => wrapMenuLine(line))
    .slice(0, QUEST_MENU_TEXT_LINES_MAX);
}

export function buildQuestMenu(
  page: QuestMenuPage,
  lines: string[],
  optionsOrPosture: QuestMenuPosture | QuestMenuBuildOptions = {}
): QuestMenuModel {
  const options: QuestMenuBuildOptions =
    typeof optionsOrPosture === 'string' ? { posture: optionsOrPosture } : optionsOrPosture;
  const acknowledged = options.acknowledged === true;
  const posture = options.posture ?? 'standing';
  const bodyFont = options.fonts?.body ?? undefined;
  const buttonFont = options.fonts?.button ?? bodyFont;
  const wrappedLines = wrapQuestMenuLines(lines);
  const lineCount = wrappedLines.length;
  const hasMessages = lineCount > 0;
  const { widthPx, heightPx, widthM, heightM } = questMenuCardMetrics(lineCount);
  const buttons = questMenuButtons(page, {
    acknowledged,
    posture,
    hasMessages: lineCount,
    settings: options.settings,
    canRematch: options.canRematch,
  });
  const { topRowY } = buttonRowsY(lineCount);

  const ops: QuestMenuDrawOp[] = [
    {
      op: 'roundRect',
      x: 0,
      y: 0,
      width: widthPx,
      height: heightPx,
      radius: QUEST_MENU_CARD_RADIUS_PX,
      color: CARD,
    },
  ];

  if (hasMessages) {
    let textY = cardPaddingY;
    for (const line of wrappedLines) {
      if (textY + 40 > topRowY - 40) break;
      ops.push({
        op: 'text',
        text: line,
        x: widthPx / 2,
        y: textY,
        size: 36,
        color: MUTED_PAPER,
        align: 'center',
        bold: false,
        ...(bodyFont ? { font: bodyFont } : {}),
        maxWidth: widthPx - cardPaddingX * 2,
      });
      textY += QUEST_MENU_TEXT_LINE_STEP_PX;
    }
    ops.push({
      op: 'roundRect',
      x: cardPaddingX,
      y: topRowY - 28,
      width: widthPx - cardPaddingX * 2,
      height: 4,
      radius: 2,
      color: DIVIDER,
    });
  }

  for (const button of buttons) {
    pushButton(ops, button, options.hover === button.action, acknowledged, buttonFont);
  }
  return {
    page,
    hasMessages,
    lineCount,
    widthPx,
    heightPx,
    widthM,
    heightM,
    buttons,
    ops,
    specKey: JSON.stringify({
      width: widthPx,
      height: heightPx,
      ops,
    }),
  };
}

export function questOutcomePhrase(
  outcome: 'blue' | 'red' | 'draw' | null | undefined,
  wins?: { blue: number; red: number } | null
): 'You Lost' | 'Draw' | `You Win ${number}-${number}` {
  if (outcome === 'red') return 'You Lost';
  if (outcome === 'draw' || outcome !== 'blue') return 'Draw';
  const clamp = (value: number) => Math.max(0, Math.min(3, Math.round(value)));
  const blue = clamp(wins?.blue ?? 0);
  const red = clamp(wins?.red ?? 0);
  return `You Win ${blue}-${red}`;
}

/** Transparent iOS outcome artwork sitting just above the compact Result buttons. */
export function buildQuestOutcomeTitle(options: {
  phrase: string;
  uri?: string | null;
  aspect?: number | null;
  fonts?: QuestMenuFonts;
}): QuestMenuTitleModel {
  const aspect = options.aspect && options.aspect > 0 ? options.aspect : 8;
  const maxWidth = QUEST_TITLE_TEXTURE.widthPx - 64;
  const maxHeight = QUEST_TITLE_TEXTURE.heightPx - 48;
  let width = maxWidth;
  let height = Math.round(width / aspect);
  if (height > maxHeight) {
    height = maxHeight;
    width = Math.round(height * aspect);
  }
  const x = Math.round((QUEST_TITLE_TEXTURE.widthPx - width) / 2);
  const y = Math.round((QUEST_TITLE_TEXTURE.heightPx - height) / 2);
  const titleFont = options.fonts?.button ?? options.fonts?.body;
  const ops: QuestMenuDrawOp[] = options.uri
    ? [
        {
          op: 'image',
          uri: options.uri,
          x,
          y,
          width,
          height,
          text: options.phrase,
        },
      ]
    : [
        {
          op: 'text',
          text: options.phrase,
          x: QUEST_TITLE_TEXTURE.widthPx / 2,
          y: y + Math.max(0, Math.round((height - 72) / 2)),
          size: 72,
          color: options.phrase === 'You Lost' ? SECONDARY : PRIMARY,
          align: 'center',
          bold: true,
          ...(titleFont ? { font: titleFont } : {}),
          maxWidth: QUEST_TITLE_TEXTURE.widthPx - 48,
        },
      ];
  return {
    widthPx: QUEST_TITLE_TEXTURE.widthPx,
    heightPx: QUEST_TITLE_TEXTURE.heightPx,
    ops,
    specKey: JSON.stringify({
      width: QUEST_TITLE_TEXTURE.widthPx,
      height: QUEST_TITLE_TEXTURE.heightPx,
      ops,
    }),
  };
}
