const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const layout = require('../src/features/quest-vr/quest-menu-layout.ts');
const {
  QUEST_MENU_ACTIONS,
  QUEST_MENU_ALERT_SHIFT_M,
  QUEST_MENU_ALERT_SIZE,
  QUEST_MENU_ALERT_TEXTURE,
  QUEST_MENU_POSE,
  QUEST_MENU_SIZE,
  QUEST_MENU_TEXTURE,
  QUEST_MENU_TEXT_LINES_MAX,
  QUEST_TITLE_POSE,
  QUEST_TITLE_SIZE,
  QUEST_TITLE_TEXTURE,
  QUEST_OPTIONS_POSE,
  QUEST_OPTIONS_SIZE,
  QUEST_OPTIONS_TEXTURE,
  buildQuestMenu,
  buildQuestMenuTitle,
  buildQuestOptionsPanel,
  questMenuButtonFrame,
  questMenuButtons,
  questMenuHit,
  questOptionsButtonFrame,
  questOptionsButtons,
  questOptionsHit,
  wrapMenuLine,
} = layout;
const {
  QUEST_OPTIONS_LAYER_MASK_FRAGMENT,
  questOptionsPanelPose,
} = require('../src/features/quest-vr/quest-menu-compositor.ts');
const {
  questPointerHover,
  questTriggerPress,
} = require('../src/features/quest-vr/quest-menu-input.ts');
const { DEFAULT_QUEST_SETTINGS } = require('../src/features/quest-vr/quest-tuning.ts');
const { ARENA_LAYOUT, ARENA_RULES } = require('../src/features/arena-fighter/arena-controller.ts');
const {
  DEFAULT_CALIBRATION,
  QUEST_WORLD_SCALE,
  ROBOT_EYE_MODEL,
  applyRig,
  eyeRingLocal,
  menuFrame,
  questFirstPersonBodyTransform,
  questRigTransform,
  stanceMarkerRingLocal,
} = require('../src/features/quest-vr/quest-head-rig.ts');
const {
  QUEST_ASSET_TIMEOUT_MS,
  QUEST_LEAVING,
  createQuestArenaSession,
} = require('../src/features/quest-vr/quest-arena-session.ts');

const source = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

function fakeClock() {
  const pending = new Map();
  return {
    pending,
    schedule(callback, delay) {
      const handle = Symbol('timer');
      pending.set(handle, { callback, delay });
      return handle;
    },
    cancel: (handle) => pending.delete(handle),
    fire() {
      for (const [handle, { callback }] of [...pending]) {
        pending.delete(handle);
        callback();
      }
    },
  };
}

function rectanglesOverlap(a, b) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

test('menu pixels and controller frames describe the same buttons', () => {
  assert.equal(Object.hasOwn(layout, 'QUEST_RING_POSE'), false);
  assert.deepEqual(QUEST_MENU_POSE.menu, {
    position: [0, -0.18, -1.5],
    rotation: [0, 0, 0],
  });
  assert.deepEqual(QUEST_MENU_POSE.ring, {
    position: [0, -0.78, -1.35],
    rotation: [0, 0, 0],
  });
  assert.deepEqual(QUEST_MENU_POSE.pause, {
    position: [0, -0.18, -1.5],
    rotation: [0, 0, 0],
  });
  assert.deepEqual(QUEST_MENU_SIZE, { widthM: 0.95, heightM: 0.3375 });
  assert.deepEqual(QUEST_MENU_ALERT_SIZE, { widthM: 0.95, heightM: 0.525 });
  assert.deepEqual(QUEST_TITLE_POSE.menu, {
    position: [0, 0.22, -1.5],
    rotation: [0, 0, 0],
  });
  assert.deepEqual(QUEST_TITLE_POSE.ring, {
    position: [0, 0.86, -2.6],
    rotation: [0, 0, 0],
  });
  assert.deepEqual(QUEST_TITLE_POSE.pause, {
    position: [0, 0.22, -1.5],
    rotation: [0, 0, 0],
  });
  assert.deepEqual(QUEST_TITLE_POSE.settings, QUEST_TITLE_POSE.menu);
  assert.deepEqual(QUEST_TITLE_POSE.result, {
    position: [0, 0.14, -1.5],
    rotation: [0, 0, 0],
  });

  const pages = {
    menu: ['solo', 'tutorial', 'exit'],
    ring: ['ready', 'back'],
    pause: ['resume', 'back', 'settings'],
    settings: [
      'music-volume',
      'sfx-volume',
      'damage-tint',
      'turn-mode',
      'movement-mode',
      'fight-indicators',
      'pause-done',
    ],
    result: ['ready', 'back'],
  };
  const seen = new Set();
  for (const page of Object.keys(pages)) {
    for (const posture of ['standing', 'seated']) {
      const buttons = questMenuButtons(page, { acknowledged: false, posture });
      assert.deepEqual(
        buttons.map((button) => button.action),
        pages[page]
      );
      assert.equal(
        new Set(buttons.map((button) => button.y)).size,
        page === 'ring' || page === 'result' ? 1 : 2
      );
      const postureButton = buttons.find((button) => button.action === 'posture');
      if (postureButton) {
        assert.equal(postureButton.label, posture === 'seated' ? 'Seated' : 'Standing');
        const standing = questMenuButtons(page, 'standing').find(
          (button) => button.action === 'posture'
        );
        assert.deepEqual(
          [postureButton.x, postureButton.y, postureButton.width, postureButton.height],
          [standing.x, standing.y, standing.width, standing.height]
        );
      }
      for (const button of buttons) {
        seen.add(button.action);
        assert.ok(button.x >= 0 && button.y >= 0);
        assert.ok(button.x + button.width <= QUEST_MENU_TEXTURE.widthPx);
        assert.ok(button.y + button.height <= QUEST_MENU_TEXTURE.heightPx);
        const frame = questMenuButtonFrame(button);
        const alertFrame = questMenuButtonFrame(
          questMenuButtons(page, { posture, hasMessages: true }).find(
            (b) => b.action === button.action
          ),
          true
        );
        // Alert expansion keeps button world Y invariant when shifted by QUEST_MENU_ALERT_SHIFT_M.
        assert.ok(
          Math.abs(alertFrame.position[1] + QUEST_MENU_ALERT_SHIFT_M - frame.position[1]) < 1e-9
        );
        assert.ok(
          Math.abs(frame.position[0]) + frame.width / 2 <= QUEST_MENU_SIZE.widthM / 2 + 1e-9
        );
        assert.ok(
          Math.abs(frame.position[1]) + frame.height / 2 <= QUEST_MENU_SIZE.heightM / 2 + 1e-9
        );
        assert.equal(questMenuHit(page, frame.position[0], frame.position[1]), button.action);
        assert.equal(
          questMenuHit(page, frame.position[0], frame.position[1] + frame.height / 2 + 0.001),
          null
        );
      }
      for (let index = 0; index < buttons.length; index++) {
        for (let other = index + 1; other < buttons.length; other++) {
          assert.equal(rectanglesOverlap(buttons[index], buttons[other]), false);
        }
      }
    }
  }
  const optionActions = questOptionsButtons().map((button) => button.action);
  assert.deepEqual(
    [...new Set([...seen, ...optionActions])].sort(),
    [...QUEST_MENU_ACTIONS].sort()
  );
  assert.equal(questMenuHit('menu', 0, 0), null);
  assert.equal(
    questMenuButtons('ring').some((button) => button.action === 'solo'),
    false
  );
  const ringButtons = questMenuButtons('ring');
  const gapM =
    ((ringButtons[1].x - (ringButtons[0].x + ringButtons[0].width)) / QUEST_MENU_TEXTURE.widthPx) *
    QUEST_MENU_SIZE.widthM;
  assert.ok(gapM > 0.06, `button gap ${gapM} m`);
  assert.ok(questMenuButtonFrame(ringButtons[0]).height >= 0.11);

  // Compact card without lines hugs buttons closely with no title or empty card body.
  for (const page of ['menu', 'ring']) {
    const compact = buildQuestMenu(page, [], { posture: 'standing' });
    assert.equal(compact.hasMessages, false);
    assert.equal(compact.widthPx, QUEST_MENU_TEXTURE.widthPx);
    assert.equal(compact.heightPx, QUEST_MENU_TEXTURE.heightPx);
    assert.equal(
      compact.ops.some((op) => op.op === 'image'),
      false,
      'compact card does not embed the floating title'
    );
  }

  const sampleTitles = {
    neo: 'assets_arena_ui_questlettering_neo',
    rock: 'assets_arena_ui_questlettering_rock',
    robots: 'assets_arena_ui_questlettering_robots',
  };
  const packed = Array.from({ length: 40 }, () => 'status '.repeat(30).trim());
  for (const page of ['menu', 'ring']) {
    for (const posture of ['standing', 'seated']) {
      const menu = buildQuestMenu(page, packed, { posture });
      assert.equal(menu.hasMessages, true);
      assert.equal(menu.heightPx, QUEST_MENU_ALERT_TEXTURE.heightPx);
      assert.ok(menu.ops.length >= 1 && menu.ops.length <= 64);
      const block = menu.ops.filter(
        (op) => op.op === 'text' && op.align === 'center' && op.size === 36
      );
      assert.equal(block.length, QUEST_MENU_TEXT_LINES_MAX);
      const divider = menu.ops.find((op) => op.op === 'roundRect' && op.color === '#334155');
      assert.ok(divider);
      for (const text of block) {
        assert.ok(text.y + text.size < divider.y);
      }
      for (const button of menu.buttons) {
        assert.ok(button.y > divider.y + divider.height);
        for (const text of block) {
          assert.equal(
            rectanglesOverlap(button, {
              x: text.x - text.maxWidth / 2,
              y: text.y,
              width: text.maxWidth,
              height: text.size,
            }),
            false
          );
        }
      }
    }
  }

  // Floating branded title has transparent surroundings (zero background roundRect) and fallback text.
  const imageTitle = buildQuestMenuTitle({ titles: sampleTitles });
  assert.equal(imageTitle.widthPx, QUEST_TITLE_TEXTURE.widthPx);
  assert.equal(imageTitle.heightPx, QUEST_TITLE_TEXTURE.heightPx);
  assert.equal(
    imageTitle.ops.some((op) => op.op === 'roundRect'),
    false,
    'floating title has no background card'
  );
  assert.deepEqual(
    imageTitle.ops.filter((op) => op.op === 'image').map((op) => op.uri),
    [sampleTitles.neo, sampleTitles.rock, sampleTitles.robots]
  );
  const textTitle = buildQuestMenuTitle();
  assert.equal(
    textTitle.ops.some((op) => op.op === 'image' || op.op === 'roundRect'),
    false
  );
  assert.deepEqual(
    textTitle.ops.map((op) => op.text),
    ['Neo', "Rock 'Em Sock 'Em", 'Robots']
  );

  const menu = buildQuestMenu('menu', ['Solo places both robots in the ring.']);
  assert.match(menu.specKey, /Solo/);
  assert.match(menu.specKey, /Tutorial/);
  assert.match(menu.specKey, /Exit/);
  assert.doesNotMatch(menu.specKey, /Recenter|Quest VR Menu|Solo Ring/);
  assert.doesNotMatch(menu.specKey, /Standing|Seated/);
  assert.match(menu.specKey, /#60a5fa/);
  assert.match(menu.specKey, /#d99a9a/);
  assert.match(menu.specKey, /#0f172a/);
  const singleMetrics = layout.questMenuCardMetrics(1);
  assert.equal(menu.lineCount, 1);
  assert.deepEqual(menu.ops[0], {
    op: 'roundRect',
    x: 0,
    y: 0,
    width: singleMetrics.widthPx,
    height: singleMetrics.heightPx,
    radius: layout.QUEST_MENU_CARD_RADIUS_PX,
    color: '#0f172a',
  });
  const oobMenu = buildQuestMenu('menu', ['Outside bounds: return toward the stance ring center.']);
  assert.equal(oobMenu.lineCount, 2);
  assert.equal(oobMenu.heightPx, 576);
  assert.equal(oobMenu.heightM, 0.45);
  for (let expectedLines = 0; expectedLines <= layout.QUEST_MENU_TEXT_LINES_MAX; expectedLines++) {
    const sampleLines =
      expectedLines === 0
        ? []
        : Array.from({ length: expectedLines }, (_, idx) => `Line ${idx + 1}`);
    const built = buildQuestMenu('menu', sampleLines);
    assert.equal(built.lineCount, expectedLines);
    if (expectedLines > 0) {
      const texts = built.ops.filter(
        (op) => op.op === 'text' && op.align === 'center' && op.size === 36
      );
      const divider = built.ops.find((op) => op.op === 'roundRect' && op.color === '#334155');
      assert.equal(texts.length, expectedLines);
      assert.ok(divider);
      const lastBottom = texts.at(-1).y + 40;
      assert.equal(
        divider.y - lastBottom,
        28,
        `${expectedLines}-line divider clears last line by 28px`
      );
      assert.equal(built.buttons[0].y - (divider.y + divider.height), 24);
    }
  }
  assert.equal(
    menu.ops.some((op) => op.op === 'roundRect' && op.color === '#09090b'),
    false
  );
  assert.doesNotMatch(menu.specKey, /#0f766e|#991b1b|#101826/);

  const ring = buildQuestMenu('ring', ['Both robots are in the ring.']);
  assert.equal(ring.buttons.find((button) => button.action === 'ready').label, 'Ready');
  const set = buildQuestMenu('ring', ['Both robots are in the ring.'], {
    acknowledged: true,
    posture: 'seated',
  });
  assert.equal(set.buttons.find((button) => button.action === 'ready').label, 'Set');
  assert.equal(
    set.buttons.find((button) => button.action === 'posture'),
    undefined
  );
  assert.equal(
    questMenuHit(
      'ring',
      questMenuButtonFrame(set.buttons[0], set.lineCount).position[0],
      questMenuButtonFrame(set.buttons[0], set.lineCount).position[1],
      { acknowledged: true, hasMessages: set.lineCount }
    ),
    'ready'
  );
  const hovered = buildQuestMenu('menu', ['Solo places both robots in the ring.'], {
    hover: 'solo',
  });
  assert.notEqual(hovered.specKey, menu.specKey);
  const solo = menu.buttons.find((button) => button.action === 'solo');
  assert.match(hovered.specKey, new RegExp(`"x":${solo.x}`));
  assert.deepEqual(wrapMenuLine('one two three', 7), ['one two', 'three']);

  const longSettings = buildQuestMenu('settings', [], {
    settings: {
      ...DEFAULT_QUEST_SETTINGS,
      musicVolume: 1,
      sfxVolume: 1,
      turnMode: 'smooth',
      movementMode: 'opponent-relative',
      fightIndicatorsEnabled: false,
    },
  });
  assert.equal(new Set(longSettings.buttons.map((button) => button.y)).size, 2);
  assert.deepEqual(
    longSettings.buttons.map((button) => button.action),
    pages.settings
  );
  for (const button of longSettings.buttons) {
    const text = longSettings.ops.find((op) => op.op === 'text' && op.text === button.label);
    assert.equal(text.size, 32);
    assert.ok(text.maxWidth <= button.width - 24);
    assert.ok(text.y >= button.y && text.y + text.size <= button.y + button.height);
    assert.ok(text.x - text.maxWidth / 2 >= 0);
    assert.ok(text.x + text.maxWidth / 2 <= QUEST_MENU_TEXTURE.widthPx);
  }
  const opponent = longSettings.ops.find((op) => op.text === 'Opponent-relative');
  const smooth = longSettings.ops.find((op) => op.text === 'Smooth turn');
  const indicatorsOff = longSettings.ops.find((op) => op.text === 'Indicators: Off');
  assert.ok(opponent.maxWidth >= 287);
  assert.ok(smooth.maxWidth >= 222);
  assert.ok(indicatorsOff.maxWidth >= 225);
});

test('the right-hand options window keeps rounds, posture, and indicators clear of the card', () => {
  assert.deepEqual(QUEST_OPTIONS_TEXTURE, { widthPx: 960, heightPx: 640 });
  assert.deepEqual(QUEST_OPTIONS_SIZE, { widthM: 0.75, heightM: 0.5 });
  assert.deepEqual(QUEST_OPTIONS_POSE.menu, {
    position: [0.94, -0.18, -1.32],
    rotation: [0, -24, 0],
  });
  assert.deepEqual(QUEST_OPTIONS_POSE.ring, {
    position: [0.92, -0.72, -1.2],
    rotation: [0, -24, 0],
  });
  assert.match(QUEST_OPTIONS_LAYER_MASK_FRAGMENT, /vec2\(0\.75, 0\.5\)/);
  const radiusM = Math.round((44 / 960) * 0.75 * 1e5) / 1e5;
  assert.match(QUEST_OPTIONS_LAYER_MASK_FRAGMENT, new RegExp(String(radiusM)));

  for (const page of ['menu', 'ring']) {
    const posed = questOptionsPanelPose(DEFAULT_CALIBRATION, page);
    const frame = menuFrame(DEFAULT_CALIBRATION);
    const yaw = frame.rotationY + QUEST_OPTIONS_POSE[page].rotation[1];
    const half = (yaw * Math.PI) / 360;
    assert.equal(posed.pose.length, 7);
    assert.equal(posed.pose[3], 0);
    assert.equal(posed.pose[5], 0);
    assert.ok(Math.abs(posed.pose[4] - Math.sin(half)) < 1e-9);
    assert.ok(Math.abs(posed.pose[6] - Math.cos(half)) < 1e-9);
    assert.ok(posed.position[0] > QUEST_MENU_POSE[page].position[0]);
  }

  const standing = buildQuestOptionsPanel({ posture: 'standing' });
  assert.equal(standing.widthPx, 960);
  assert.equal(standing.heightPx, 640);
  assert.equal(standing.widthM, 0.75);
  assert.equal(standing.heightM, 0.5);
  assert.ok(standing.ops.length <= 200);
  assert.ok(standing.ops.every((op) => op.op === 'roundRect' || op.op === 'text'));
  assert.deepEqual(
    standing.buttons.map((button) => button.action),
    [
      'posture',
      'rounds-1',
      'rounds-3',
      'rounds-5',
      'cpu-easy',
      'cpu-normal',
      'cpu-hard',
      'fight-indicators',
    ]
  );
  assert.equal(standing.buttons[0].label, 'Mode: Standing');
  assert.equal(standing.buttons.at(-1).label, 'Indicators: Off');
  assert.match(standing.specKey, /Options/);
  assert.match(standing.specKey, /Rounds/);
  const roundsText = standing.ops.find((op) => op.op === 'text' && op.text === 'Rounds');
  assert.equal(roundsText.align, 'left');
  assert.ok(roundsText.maxWidth <= 168);
  for (const button of standing.buttons) {
    assert.ok(button.x >= 0 && button.y >= 0);
    assert.ok(button.x + button.width <= QUEST_OPTIONS_TEXTURE.widthPx);
    assert.ok(button.y + button.height <= QUEST_OPTIONS_TEXTURE.heightPx);
    const frame = questOptionsButtonFrame(button);
    assert.ok(
      Math.abs(frame.position[0]) + frame.width / 2 <= QUEST_OPTIONS_SIZE.widthM / 2 + 1e-9
    );
    assert.ok(
      Math.abs(frame.position[1]) + frame.height / 2 <= QUEST_OPTIONS_SIZE.heightM / 2 + 1e-9
    );
    assert.equal(questOptionsHit(frame.position[0], frame.position[1]), button.action);
    const label = standing.ops.find((op) => op.op === 'text' && op.text === button.label);
    assert.ok(label.y >= button.y && label.y + label.size <= button.y + button.height);
    assert.ok(label.maxWidth <= button.width - 32);
  }
  for (let index = 0; index < standing.buttons.length; index++) {
    for (let other = index + 1; other < standing.buttons.length; other++) {
      assert.equal(rectanglesOverlap(standing.buttons[index], standing.buttons[other]), false);
    }
    const roundsBox = {
      x: roundsText.x,
      y: roundsText.y,
      width: roundsText.maxWidth,
      height: roundsText.size,
    };
    assert.equal(rectanglesOverlap(roundsBox, standing.buttons[index]), false);
  }
  const selectedRound = standing.buttons.find((button) => button.action === 'rounds-3');
  const selectedFill = standing.ops.find(
    (op) => op.op === 'roundRect' && op.x === selectedRound.x && op.y === selectedRound.y
  );
  assert.equal(selectedFill.color, '#075985');
  for (const action of ['rounds-1', 'rounds-5']) {
    const button = standing.buttons.find((item) => item.action === action);
    const fill = standing.ops.find(
      (op) => op.op === 'roundRect' && op.x === button.x && op.y === button.y
    );
    assert.equal(fill.color, '#1e293b');
  }

  const seated = buildQuestOptionsPanel({
    posture: 'seated',
    settings: { ...DEFAULT_QUEST_SETTINGS, rounds: 1, fightIndicatorsEnabled: true },
    hover: 'rounds-5',
  });
  assert.equal(seated.buttons.find((button) => button.action === 'posture').label, 'Mode: Seated');
  assert.equal(
    seated.buttons.find((button) => button.action === 'fight-indicators').label,
    'Indicators: On'
  );
  const seatedRound = seated.buttons.find((button) => button.action === 'rounds-1');
  assert.equal(
    seated.ops.find(
      (op) => op.op === 'roundRect' && op.x === seatedRound.x && op.y === seatedRound.y
    ).color,
    '#075985'
  );
  const hoveredRound = seated.buttons.find((button) => button.action === 'rounds-5');
  assert.equal(
    seated.ops.find(
      (op) => op.op === 'roundRect' && op.x === hoveredRound.x && op.y === hoveredRound.y
    ).color,
    '#334155'
  );
  const indicatorsOn = seated.buttons.find((button) => button.action === 'fight-indicators');
  assert.equal(
    seated.ops.find(
      (op) => op.op === 'roundRect' && op.x === indicatorsOn.x && op.y === indicatorsOn.y
    ).color,
    '#075985'
  );
});

const degrees = (radians) => (radians * 180) / Math.PI;

test('uppercut lift raises the wearer eye and keeps the stance marker on the floor', () => {
  const anchor = { x: -0.04, z: 0.06, yaw: 90 };
  const lifted = { ...anchor, lift: 0.18 };
  const eye = eyeRingLocal(anchor);
  const liftedEye = eyeRingLocal(lifted);
  assert.deepEqual([liftedEye[0], liftedEye[2]], [eye[0], eye[2]]);
  assert.ok(Math.abs(liftedEye[1] - eye[1] - lifted.lift) < 1e-9);
  const marker = stanceMarkerRingLocal(lifted);
  assert.deepEqual(marker, [eye[0], ARENA_LAYOUT.floorHeight, eye[2]]);
  const baseline = applyRig(questRigTransform(DEFAULT_CALIBRATION, anchor), marker);
  const launched = applyRig(questRigTransform(DEFAULT_CALIBRATION, lifted), marker);
  assert.ok(Math.abs(baseline[1] - launched[1] - lifted.lift * QUEST_WORLD_SCALE) < 1e-9);
  for (const lift of [undefined, NaN, Infinity, -Infinity]) {
    assert.deepEqual(eyeRingLocal({ ...anchor, lift }), eye);
    assert.deepEqual(
      questFirstPersonBodyTransform({ ...anchor, lift }, DEFAULT_CALIBRATION, 90),
      questFirstPersonBodyTransform(anchor, DEFAULT_CALIBRATION, 90)
    );
  }
});

test('first-person body follows head yaw around the same scaled eye point', () => {
  const anchor = { x: -0.04, z: 0.06, yaw: 155, lift: 0.18 };
  const cal = { ...DEFAULT_CALIBRATION, yaw: 170 };
  const eye = eyeRingLocal(anchor);
  const eyeForward = ROBOT_EYE_MODEL[2] * ARENA_LAYOUT.fighterScale;
  const eyeHeight = ROBOT_EYE_MODEL[1] * ARENA_LAYOUT.fighterScale;
  const baseY = ARENA_LAYOUT.floorHeight + ARENA_LAYOUT.footOffset + anchor.lift;
  const neutral = questFirstPersonBodyTransform(anchor, cal, cal.yaw);
  assert.deepEqual(neutral.position, [anchor.x, baseY, anchor.z]);

  for (const [liveYaw, expectedBodyYaw] of [
    [170, 155],
    [-150, -165],
    [100, 85],
  ]) {
    const { position, rotation } = questFirstPersonBodyTransform(anchor, cal, liveYaw);
    assert.deepEqual(rotation, [0, expectedBodyYaw, 0]);
    assert.equal(position[1], baseY);
    const r = (rotation[1] * Math.PI) / 180;
    const reconstructedEye = [
      position[0] + eyeForward * Math.sin(r),
      position[1] + eyeHeight,
      position[2] + eyeForward * Math.cos(r),
    ];
    assert.ok(reconstructedEye.every((coordinate, i) => Math.abs(coordinate - eye[i]) < 1e-9));
    if (liveYaw !== cal.yaw) assert.notDeepEqual(position, neutral.position);
  }
});

function panelView(pose, size = QUEST_MENU_SIZE) {
  const [x, y, z] = pose.position;
  const ahead = -z;
  return {
    distance: Math.hypot(x, y, z),
    elevation: degrees(Math.atan2(y, Math.hypot(x, z))),
    width: degrees(2 * Math.atan(size.widthM / 2 / ahead)),
    top: degrees(Math.atan2(y + size.heightM / 2, ahead)),
    bottom: degrees(Math.atan2(y - size.heightM / 2, ahead)),
  };
}

test('both menu pages sit at a readable distance and angle', () => {
  for (const page of ['menu', 'ring']) {
    const pose = QUEST_MENU_POSE[page];
    assert.deepEqual(pose.rotation, [0, 0, 0]);
    assert.ok(pose.position[2] < 0, `${page} must be in front`);
    const view = panelView(pose);
    assert.ok(view.distance >= 1.45 && view.distance <= 1.7, `${page} distance ${view.distance}`);
    assert.ok(view.width >= 30 && view.width <= 45, `${page} width ${view.width}`);
    // Button label text (54 px on 1216 px = ~0.042 m) stays > 1.4 degrees tall.
    const labelM = (54 / QUEST_MENU_TEXTURE.widthPx) * QUEST_MENU_SIZE.widthM;
    assert.ok(degrees(labelM / view.distance) >= 1.4, `${page} button text too small`);

    const titleView = panelView(QUEST_TITLE_POSE[page], QUEST_TITLE_SIZE[page]);
    assert.ok(
      titleView.bottom > view.top + (page === 'menu' ? 0.2 : 0),
      `${page} title clears card`
    );
    assert.ok(titleView.top < 25, `${page} title clears 29.3-deg sky diagnostics`);
  }
  const menu = panelView(QUEST_MENU_POSE.menu);
  assert.ok(menu.elevation <= -4 && menu.elevation >= -10, `menu elevation ${menu.elevation}`);
  assert.ok(Math.abs(menu.distance - 1.51) < 0.02);
  const ring = panelView(QUEST_MENU_POSE.ring);
  assert.ok(ring.elevation <= -28 && ring.elevation >= -33, `ring elevation ${ring.elevation}`);
  assert.ok(ring.distance > 1.5, 'ring page must be farther than the old 0.93 m');
  assert.ok(ring.top < -20, `ring top edge ${ring.top}`);
});

test('the upright ring panel keeps the opponent head and torso in view', () => {
  const pose = QUEST_MENU_POSE.ring;
  assert.deepEqual(pose.rotation, [0, 0, 0]);

  const glb = fs.readFileSync(
    path.join(__dirname, '../assets/arena/Mike_Player2_RedOrange_Combat_AR.glb')
  );
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString('utf8'));
  for (const node of json.nodes) {
    if (node.mesh === undefined) continue;
    assert.equal(node.translation, undefined);
    assert.equal(node.rotation, undefined);
    assert.equal(node.scale, undefined);
  }
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const mesh of json.meshes) {
    for (const primitive of mesh.primitives) {
      const accessor = json.accessors[primitive.attributes.POSITION];
      for (let axis = 0; axis < 3; axis++) {
        min[axis] = Math.min(min[axis], accessor.min[axis]);
        max[axis] = Math.max(max[axis], accessor.max[axis]);
      }
    }
  }

  const scale = ARENA_LAYOUT.fighterScale;
  const fighterY = ARENA_LAYOUT.floorHeight + ARENA_LAYOUT.footOffset;
  const eyeModel = [0, 1.1271, 0.2028];
  const rotateY = (yaw, point) => {
    const radians = (yaw * Math.PI) / 180;
    const cosine = Math.cos(radians);
    const sine = Math.sin(radians);
    return [point[0] * cosine + point[2] * sine, point[1], -point[0] * sine + point[2] * cosine];
  };
  const ringLocal = (anchor, point) => {
    const placed = rotateY(
      anchor.yaw,
      point.map((value) => value * scale)
    );
    return [anchor.x + placed[0], fighterY + placed[1], anchor.z + placed[2]];
  };
  const blue = { x: -ARENA_RULES.spawn, z: 0, yaw: 90 };
  const red = { x: ARENA_RULES.spawn, z: 0, yaw: -90 };
  const eye = ringLocal(blue, eyeModel);
  const world = (point) =>
    rotateY(
      90,
      point.map((value, index) => (value - eye[index]) * 16)
    );
  assert.ok(world(eye).every((value) => Math.abs(value) < 1e-9));

  const halfWidth = QUEST_MENU_SIZE.widthM / 2;
  const halfHeight = QUEST_MENU_SIZE.heightM / 2;
  const hidden = (point) => {
    assert.ok(point[2] < pose.position[2]);
    const t = pose.position[2] / point[2];
    assert.ok(t > 0 && t < 1);
    const hitX = t * point[0] - pose.position[0];
    const hitY = t * point[1] - pose.position[1];
    return Math.abs(hitX) <= halfWidth && Math.abs(hitY) <= halfHeight;
  };
  // Top corners (head and raised arms) and the bounding-box center stay clear.
  for (const x of [min[0], max[0]]) {
    for (const z of [min[2], max[2]]) {
      assert.equal(hidden(world(ringLocal(red, [x, max[1], z]))), false);
    }
  }
  const midY = (min[1] + max[1]) / 2;
  assert.equal(hidden(world(ringLocal(red, [0, midY, 0]))), false);
  // Walk up the opponent's centerline at its near, middle and far depth. Only
  // the lower legs (under ~0.65 m of the 1.92 m robot in VR) may be hidden.
  for (const z of [min[2], 0, max[2]]) {
    const floorVR = world(ringLocal(red, [0, 0, z]))[1];
    let lowestVisible = null;
    for (let y = max[1]; y >= min[1]; y -= 0.002) {
      const point = world(ringLocal(red, [0, y, z]));
      if (hidden(point)) break;
      lowestVisible = point[1] - floorVR;
    }
    assert.ok(lowestVisible !== null && lowestVisible < 0.7, `z ${z}: lowest ${lowestVisible}`);
  }
});

test('trigger presses and hover ignore gaze, grips, and repeat clicks', () => {
  const state = { down: new Set() };
  assert.equal(questTriggerPress(state, 1, 1), 'activate');
  assert.equal(questTriggerPress(state, 1, 1), 'ignore');
  assert.equal(questTriggerPress(state, 3, 1), 'ignore');
  assert.equal(questTriggerPress(state, 2, 1), 'release');
  assert.equal(questTriggerPress(state, 1, 1), 'activate');
  assert.equal(questTriggerPress(state, 1, 4), 'activate');
  for (const source of [3, 5, 6, 7, 8, 9, 12])
    assert.equal(questTriggerPress({ down: new Set() }, 1, source), 'ignore', `source ${source}`);
  const hover = new Set();
  assert.equal(questPointerHover(hover, true, 12), false);
  assert.equal(questPointerHover(hover, true, 1), true);
  assert.equal(questPointerHover(hover, false, 12), true);
  assert.equal(questPointerHover(hover, true, 8), true);
  assert.equal(questPointerHover(hover, false, 1), false);
});

test('Ready starts the virtual Quest match once assets load without asserting AR tracking', () => {
  const clock = fakeClock();
  const session = createQuestArenaSession(clock);
  assert.equal(session.ready().reason, 'no-match');
  const sessionSource = source('src/features/quest-vr/quest-arena-session.ts');
  assert.doesNotMatch(sessionSource, /setTracking|setPlacement/);

  assert.equal(session.solo(), true);
  // Queue Ready before assets finish loading; loading completes into countdown automatically.
  const queued = session.ready();
  assert.equal(queued.called, false);
  assert.equal(queued.started, false);
  assert.equal(queued.reason, 'loading');
  assert.equal(session.getSnapshot().acknowledged, true);

  const open = session.getSnapshot();
  session.assetLoaded(open.lease, open.token, open.placementVersion, 'arena');
  session.assetLoaded(open.lease, open.token, open.placementVersion, 'blue');
  session.assetLoaded(open.lease, open.token, open.placementVersion, 'red');

  const started = session.getSnapshot();
  assert.equal(started.assetsLoaded, 3);
  assert.equal(started.virtualReady, true);
  assert.equal(started.tracking, false);
  assert.equal(started.placed, false);
  assert.equal(started.stage, 'countdown');
  assert.equal(started.lastReady?.reason, 'started');
  session.dispose();
});

test('solo keeps ArenaMatch virtually ready without AR tracking and cleans up leases', () => {
  const clock = fakeClock();
  const session = createQuestArenaSession(clock);
  assert.equal(session.getSnapshot().page, 'menu');
  assert.equal(session.ready().reason, 'no-match');
  assert.equal(session.solo(), true);
  assert.equal(session.solo(), false);
  const opened = session.getSnapshot();
  assert.equal(opened.page, 'ring');
  assert.equal(opened.mode, 'solo');
  assert.equal(opened.stage, 'lobby');
  assert.equal(opened.virtualReady, true);
  assert.equal(opened.tracking, false);
  assert.equal(opened.placed, false);
  assert.equal(opened.landscape, true);
  assert.equal(opened.canReady, false);
  assert.equal(opened.localReady, false);
  assert.equal(opened.acknowledged, false);
  assert.match(opened.lines.join('\n'), /Both robots are in the ring/);

  const staleLease = opened.lease;
  session.assetLoaded(staleLease, opened.token, opened.placementVersion, 'arena');
  session.assetLoaded(staleLease, opened.token, opened.placementVersion, 'blue');
  session.assetLoaded(staleLease, opened.token, opened.placementVersion, 'red');
  assert.equal(session.getSnapshot().assetsLoaded, 3);
  assert.equal(session.getSnapshot().canReady, true);
  assert.equal(session.getSnapshot().tracking, false);
  assert.equal(session.getSnapshot().placed, false);
  assert.equal(session.getSnapshot().stage, 'lobby');
  assert.equal(clock.pending.size, 0);

  const result = session.ready();
  const afterReady = session.getSnapshot();
  assert.equal(result.called, true);
  assert.equal(result.started, true);
  assert.equal(result.reason, 'started');
  assert.equal(afterReady.stage, 'countdown');
  assert.equal(afterReady.virtualReady, true);
  assert.equal(afterReady.acknowledged, true);
  assert.equal(afterReady.tracking, false);
  assert.equal(afterReady.placed, false);

  assert.equal(session.back(), 'menu');
  assert.equal(session.getSnapshot().mode, null);
  assert.equal(session.getSnapshot().page, 'menu');
  assert.equal(session.getSnapshot().acknowledged, false);
  session.assetLoaded(staleLease, opened.token, opened.placementVersion, 'arena');
  assert.equal(session.solo(), true);
  const reopened = session.getSnapshot();
  assert.notEqual(reopened.lease, staleLease);
  assert.equal(reopened.assetsLoaded, 0);
  session.assetLoaded(staleLease, opened.token, opened.placementVersion, 'arena');
  assert.equal(session.getSnapshot().assetsLoaded, 0);
  session.exit();
  assert.equal(session.getSnapshot().mode, null);
  assert.equal(session.getSnapshot().leaving, true);
  assert.deepEqual(session.getSnapshot().lines, [QUEST_LEAVING]);
  session.dispose();
  session.dispose();
  assert.equal(session.solo(), false);
});

test('a missed arena asset is reported without asserting tracking', () => {
  const clock = fakeClock();
  const session = createQuestArenaSession(clock);
  session.solo();
  assert.equal([...clock.pending.values()][0].delay, QUEST_ASSET_TIMEOUT_MS);
  clock.fire();
  const failed = session.getSnapshot();
  assert.match(failed.message, /Arena could not load/);
  assert.equal(failed.tracking, false);
  assert.equal(failed.placed, false);
  assert.equal(failed.stage, 'lobby');
  session.back();
  assert.equal(clock.pending.size, 0);
});

test('the Quest scene stays on the existing virtual navigator and stock assets', () => {
  const scene = source('src/features/quest-vr/quest-arena-scene.native.tsx');
  const navigator = source('src/features/quest-vr/quest-xr-navigator.native.tsx');
  const moduleSource = source(
    'modules/quest-panel/native/src/main/java/expo/modules/questpanel/QuestPanelModule.kt'
  );
  assert.match(scene, /Fight_Arena\.glb/);
  assert.match(scene, /Mike_Player1_Blue_Combat_AR\.glb/);
  assert.match(scene, /Mike_Player2_RedOrange_Combat_AR\.glb/);
  assert.match(scene, /ARENA_LAYOUT/);
  assert.match(scene, /questMenuHit/);
  assert.match(scene, /questMenuButtonFrame\(/);
  assert.match(scene, /questPanelNative/);
  assert.match(scene, /questTriggerPress/);
  assert.match(scene, /questPointerHover/);
  assert.match(scene, /onClickState/);
  assert.match(scene, /createQuestMenuCompositor/);
  assert.match(scene, /questMenuLayerMask/);
  assert.doesNotMatch(scene, /menu-background\.png/);
  assert.match(scene, /quest-lettering\/neo\.png/);
  assert.match(scene, /quest-lettering\/rock\.png/);
  assert.match(scene, /quest-lettering\/robots\.png/);
  assert.match(scene, /ArenaNotoSans\.ttf/);
  assert.match(scene, /ArenaNotoSansSemibold\.ttf/);
  assert.match(scene, /resolveQuestMenuAssetFile/);
  assert.doesNotMatch(source('src/features/quest-vr/quest-menu-layout.ts'), /menu-background/);
  assert.match(scene, /session\.exit\(\)/);
  assert.match(scene, /questPanelNative\?\.exitApp\?\.\(\)/);
  assert.doesNotMatch(scene, /exitVRScene\(\)/);
  assert.doesNotMatch(scene, /onClick=\{/);
  assert.doesNotMatch(scene, /exitRequest !== null/);
  assert.doesNotMatch(scene, /ViroARScene|ViroXRSceneNavigator|setTracking|setPlacement/);
  assert.match(scene, /ViroGameLoop/);
  assert.match(scene, /ViroGameLoopUtils/);
  assert.doesNotMatch(scene, /delay:\s*1/);
  assert.match(
    scene,
    /name: applied\.name,\s*loop: applied\.loop,\s*run: true,\s*interruptible: false/
  );
  assert.match(scene, /name: clip,\s*loop,\s*run: true,\s*interruptible: true/);
  assert.match(scene, /scheduleAnimationFrame\(\(\) =>/);
  assert.doesNotMatch(scene, /interruptible:\s*true,\s*delay/);
  assert.match(scene, /wrap180\(cal\.yaw - cache\.calYaw\)\) >= 12/);
  assert.match(scene, /view\.stage === 'countdown'/);
  assert.match(navigator, /passthroughEnabled=\{false\}/);
  assert.doesNotMatch(navigator, /hdrEnabled=\{false\}/);
  assert.match(navigator, /\bhdrEnabled\b/);
  assert.match(navigator, /bloomEnabled=\{false\}/);
  assert.match(navigator, /quest-arena-scene\.native/);
  assert.equal(
    fs.existsSync(path.join(__dirname, '../src/features/quest-vr/quest-smoke-scene.native.tsx')),
    false
  );
  assert.match(moduleSource, /"image"/);
  assert.match(moduleSource, /BitmapFactory\.decodeFile/);
  assert.match(moduleSource, /FILTER_BITMAP_FLAG/);
  assert.match(moduleSource, /Typeface\.createFromFile/);
  assert.match(moduleSource, /drawExecutor/);
  assert.match(moduleSource, /android_res/);
  // The module draws pixels only. The patched renderer owns the XR layer, and
  // nothing registers Viro materials any more.
  assert.match(moduleSource, /System\.loadLibrary\("viro_renderer"\)/);
  assert.match(moduleSource, /external fun nativeDraw/);
  assert.match(moduleSource, /external fun nativeRefSpaceEpoch/);
  assert.doesNotMatch(moduleSource, /XrSession|xrCreate|VRTMaterialManager|setJSMaterials/);
  assert.equal(fs.existsSync(path.join(__dirname, '../modules/quest-menu-texture')), false);
  // The renderer plugin already wires the patched AAR; no extra compositor plugin.
  assert.doesNotMatch(source('app.config.ts'), /QUEST_COMPOSITOR|quest-compositor/);
});

test('QuestArenaScene mounts immersive before syncRuntimeActive and keeps the three menu layers drawn', () => {
  const ts = require('typescript');
  const vm = require('node:vm');
  const { createQuestRuntime } = require('../src/features/quest-vr/quest-runtime-store.ts');
  const sessionMod = require('../src/features/quest-vr/quest-arena-session.ts');
  const compositorMod = require('../src/features/quest-vr/quest-menu-compositor.ts');

  const runtime = createQuestRuntime(fakeClock());
  runtime.sceneMounted();
  runtime.vrActivityStateChanged('paused');
  runtime.vrActivityStateChanged('stopped');
  runtime.appStateChanged(false);
  runtime.sceneUnmounted();
  assert.equal(runtime.getSnapshot().status, 'returned');
  assert.equal(runtime.getSnapshot().vrActivityState, 'stopped');
  assert.equal(runtime.getSnapshot().appActive, false);

  const order = [];
  const sceneMounted = runtime.sceneMounted.bind(runtime);
  runtime.sceneMounted = () => {
    order.push('sceneMounted');
    return sceneMounted();
  };
  const readSnapshot = runtime.getSnapshot.bind(runtime);
  runtime.getSnapshot = () => {
    const snap = readSnapshot();
    order.push(`snapshot:${snap.status}:${snap.vrActivityState}:${snap.appActive}`);
    return snap;
  };

  const hides = { menu: 0, title: 0, options: 0 };
  const draws = { menu: 0, title: 0, options: 0 };
  const replays = { menu: 0, title: 0, options: 0 };
  const appActiveCalls = [];
  const sampleHandlers = new Set();
  let liveGeneration = 0;
  let compositorCreates = 0;
  let states = [];
  let stateIndex = 0;
  let effects = [];
  let effectIndex = 0;
  let refs = [];
  let refIndex = 0;
  let memos = [];
  let memoIndex = 0;

  const trackerSnapshot = {
    status: 'tracking',
    message: null,
    pose: null,
    raw: null,
    outOfBounds: false,
    anchor: null,
    sampleHz: 72,
    referenceResets: 0,
    calibration: { origin: [0, 0, 0], yaw: 0, posture: 'standing', source: 'default', entry: 1 },
  };
  const layerNative = (slot) => ({
    open: () => 1,
    draw: () => {
      draws[slot] += 1;
    },
    invalidate: () => {},
    status: () => 1,
    hide: () => {},
  });
  const menuNative = layerNative('menu');
  const titleNative = {
    openTitle: () => 1,
    drawTitle: () => {
      draws.title += 1;
    },
    invalidateTitle: () => {},
    statusTitle: () => 1,
    hideTitle: () => {},
    refSpaceEpoch: () => 0,
    exitApp: () => {},
  };
  const manualClock = {
    now: () => 0,
    schedule: () => 0,
    cancel: () => {},
  };

  const mocks = {
    react: {
      memo: (component) => component,
      useCallback: (fn) => fn,
      useState: (initial) => {
        const idx = stateIndex++;
        if (!(idx in states)) states[idx] = typeof initial === 'function' ? initial() : initial;
        return [states[idx], () => {}];
      },
      useEffect: (effect) => {
        const idx = effectIndex++;
        if (!effects[idx]) effects[idx] = { cleanup: effect() };
      },
      useMemo: (fn, deps) => {
        const idx = memoIndex++;
        const prev = memos[idx];
        const changed = !prev || !deps || deps.some((dep, i) => !Object.is(dep, prev.deps[i]));
        if (changed) memos[idx] = { deps, value: fn() };
        return memos[idx].value;
      },
      useRef: (initial) => {
        const idx = refIndex++;
        if (!(idx in refs)) refs[idx] = { current: initial };
        return refs[idx];
      },
      useSyncExternalStore: (_subscribe, get) => get(),
    },
    'react/jsx-runtime': {
      jsx: (type, props, key) => ({ type, props: props ?? {}, key }),
      jsxs: (type, props, key) => ({ type, props: props ?? {}, key }),
      Fragment: 'Fragment',
    },
    'expo-asset': {
      Asset: {
        fromModule: (id) => ({ uri: `file:///${id}`, localUri: `file:///${id}` }),
      },
    },
    '@reactvision/react-viro': new Proxy(
      { ViroMaterials: { createMaterials: () => {} } },
      { get: (target, prop) => (prop in target ? target[prop] : String(prop)) }
    ),
    '../arena-fighter/arena-controller.ts': require('../src/features/arena-fighter/arena-controller.ts'),
    '../../../assets/arena/Fight_Arena.glb': 'arena.glb',
    '../../../assets/arena/Mike_Player1_Blue_Combat_AR.glb': 'blue.glb',
    '../../../assets/arena/Mike_Player2_RedOrange_Combat_AR.glb': 'red.glb',
    '../../../assets/arena/quest/quest-blue-body.glb': 'body.glb',
    '../../../assets/arena/quest/quest-blue-upper-left.glb': 'upper-left.glb',
    '../../../assets/arena/quest/quest-blue-upper-right.glb': 'upper-right.glb',
    '../../../assets/arena/quest/quest-blue-forearm-left.glb': 'forearm-left.glb',
    '../../../assets/arena/quest/quest-blue-forearm-right.glb': 'forearm-right.glb',
    '../../../assets/arena/quest/quest-blue-hand-left.glb': 'hand-left.glb',
    '../../../assets/arena/quest/quest-blue-hand-right.glb': 'hand-right.glb',
    '../../../assets/arena/quest/quest-damage-vignette.png': 'vignette.png',
    '../../../assets/arena/ui/ArenaNotoSans.ttf': 'sans.ttf',
    '../../../assets/arena/ui/ArenaNotoSansSemibold.ttf': 'sans-semibold.ttf',
    '../../../assets/arena/ui/quest-lettering/neo.png': 'neo.png',
    '../../../assets/arena/ui/quest-lettering/rock.png': 'rock.png',
    '../../../assets/arena/ui/quest-lettering/robots.png': 'robots.png',
    '../../../modules/quest-panel/src/index.ts': {
      questPanelAvailable: () => true,
      questPanelNative: { ...menuNative, ...titleNative },
    },
    '../../../modules/quest-input/src/index.ts': {
      questRigSyncAvailable: () => false,
      questInputNative: {
        openDiagnostics: () => 1,
        drawDiagnostics: () => {
          draws.options += 1;
        },
        invalidateDiagnostics: () => {},
        statusDiagnostics: () => 1,
        hideDiagnostics: () => {},
        readMovementMode: () => null,
        writeMovementMode: () => true,
        readMatchRounds: () => 3,
        writeMatchRounds: () => {},
        readFightIndicators: () => true,
        writeFightIndicators: () => {},
        setPointersVisible: () => true,
        triggerHaptic: () => false,
      },
    },
    './quest-first-person-arms.ts': require('../src/features/quest-vr/quest-first-person-arms.ts'),
    './quest-head-rig.ts': require('../src/features/quest-vr/quest-head-rig.ts'),
    './quest-head-tracker.ts': {
      questHeadTracker: {
        subscribe: () => () => {},
        getSnapshot: () => trackerSnapshot,
        setRefSpaceEpochSource: () => {},
        dispose: () => {},
        onCameraTransform: () => {},
        calibrateForSolo: () => {},
        cyclePosture: () => {},
        subscribeLive: () => () => {},
      },
    },
    './quest-combat-hud.ts': require('../src/features/quest-vr/quest-combat-hud.ts'),
    './quest-menu-asset-uri.ts': require('../src/features/quest-vr/quest-menu-asset-uri.ts'),
    './quest-menu-compositor.ts': {
      ...compositorMod,
      createQuestMenuCompositor: (backend, options) => {
        const slot = ['menu', 'title', 'options'][compositorCreates++] ?? 'extra';
        const compositor = compositorMod.createQuestMenuCompositor(backend, {
          ...options,
          clock: manualClock,
        });
        const hide = compositor.hide.bind(compositor);
        const replay = compositor.replay.bind(compositor);
        return {
          ...compositor,
          hide() {
            hides[slot] += 1;
            return hide();
          },
          replay() {
            replays[slot] += 1;
            return replay();
          },
        };
      },
    },
    './quest-menu-input.ts': require('../src/features/quest-vr/quest-menu-input.ts'),
    './quest-menu-layer.ts': require('../src/features/quest-vr/quest-menu-layer.ts'),
    './quest-menu-layout.ts': require('../src/features/quest-vr/quest-menu-layout.ts'),
    './quest-arena-audio.native.ts': { useQuestArenaAudio: () => {} },
    './quest-tuning.ts': require('../src/features/quest-vr/quest-tuning.ts'),
    './quest-diagnostics-layout.ts': require('../src/features/quest-vr/quest-diagnostics-layout.ts'),
    './quest-arena-session.ts': {
      ...sessionMod,
      createQuestArenaSession: (...args) => {
        const session = sessionMod.createQuestArenaSession(...args);
        const setAppActive = session.setAppActive.bind(session);
        session.setAppActive = (active) => {
          appActiveCalls.push(active);
          return setAppActive(active);
        };
        return session;
      },
    },
    './quest-runtime-store.ts': { questRuntime: runtime },
    './quest-input-visualizer.native.tsx': {
      createSceneQuestInputSource: () => ({
        start: () => {},
        stop: () => {},
        subscribe: () => () => {},
        getSnapshot: () => ({ status: 'waiting', latest: null }),
        onSample: (cb) => {
          sampleHandlers.add(cb);
          return () => sampleHandlers.delete(cb);
        },
        getLiveState: () => ({ generation: liveGeneration, nowNs: null, latest: null }),
      }),
      QuestDiagnosticsPanel: 'QuestDiagnosticsPanel',
      QuestInputMarkers: 'QuestInputMarkers',
    },
  };

  const output = ts.transpileModule(source('src/features/quest-vr/quest-arena-scene.native.tsx'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(output, {
    module: mod,
    exports: mod.exports,
    console,
    Date,
    setTimeout,
    clearTimeout,
    require: (name) => {
      if (!(name in mocks)) throw new Error('Missing mock: ' + name);
      return mocks[name];
    },
  });

  mod.exports.default();
  const mountedAt = order.indexOf('sceneMounted');
  const snapshotAt = order.findIndex((entry) => entry.startsWith('snapshot:'));
  assert.ok(mountedAt >= 0 && snapshotAt > mountedAt, order.join(' | '));
  assert.equal(order[snapshotAt], 'snapshot:immersive:unknown:true');
  assert.equal(readSnapshot().status, 'immersive');
  assert.equal(readSnapshot().vrActivityState, 'unknown');
  assert.equal(readSnapshot().appActive, true);
  assert.equal(hides.menu, 0);
  assert.equal(hides.title, 0);
  assert.equal(hides.options, 0);
  assert.ok(draws.menu > 0, 'menu compositor drawn');
  assert.ok(draws.title > 0, 'title compositor drawn');
  assert.ok(draws.options > 0, 'options compositor drawn');
  assert.equal(appActiveCalls.includes(false), false);

  liveGeneration = 1;
  for (const handler of sampleHandlers) handler(null, 'live', undefined);
  assert.equal(replays.menu, 0);
  liveGeneration = 2;
  for (const handler of sampleHandlers) handler(null, 'live', undefined);
  assert.equal(replays.menu, 1);
  assert.equal(replays.title, 1);
  assert.equal(replays.options, 1);

  for (const effect of effects) effect.cleanup?.();
});
