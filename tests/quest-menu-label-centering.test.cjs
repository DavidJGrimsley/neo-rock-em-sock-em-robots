const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  buildQuestMenu,
  buildQuestOptionsPanel,
  buildQuestMenuTitle,
  questMenuButtons,
  questMenuHit,
  questMenuButtonFrame,
  questOptionsButtons,
  questOptionsHit,
  questOptionsButtonFrame,
} = require('../src/features/quest-vr/quest-menu-layout.ts');

const source = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

const PAGES = ['menu', 'ring', 'pause', 'settings', 'result'];

function labelFor(model, button) {
  const label = model.ops.find((op) => op.op === 'text' && op.text === button.label);
  assert.ok(label, `missing label op for ${button.action}`);
  return label;
}

test('every menu button label is vertically centred on its button', () => {
  for (const page of PAGES) {
    for (const lines of [[], ['A one line message'], ['Line one', 'Line two', 'Line three']]) {
      const model = buildQuestMenu(page, lines, {
        fonts: { button: 'file:///ArenaNotoSansSemibold.ttf' },
      });
      assert.ok(model.buttons.length > 0);
      for (const button of model.buttons) {
        const label = labelFor(model, button);
        assert.equal(label.centerY, button.y + button.height / 2, `${page}/${button.action}`);
        // The em-box fallback for older renderers is unchanged and stays inside the button.
        assert.equal(label.y, button.y + (button.height - label.size) / 2);
        assert.ok(label.y >= button.y && label.y + label.size <= button.y + button.height);
        assert.equal(label.align, 'center');
        assert.equal(label.x, button.x + button.width / 2);
      }
    }
  }
});

test('options chips and the Rounds / CPU row labels share their row centre', () => {
  const panel = buildQuestOptionsPanel({ posture: 'standing' });
  for (const button of panel.buttons) {
    const label = labelFor(panel, button);
    assert.equal(label.centerY, button.y + button.height / 2, button.action);
    assert.ok(label.y >= button.y && label.y + label.size <= button.y + button.height);
  }
  const rounds = panel.ops.find((op) => op.op === 'text' && op.text === 'Rounds');
  const cpu = panel.ops.find((op) => op.op === 'text' && op.text === 'CPU');
  const roundChip = panel.buttons.find((b) => b.action === 'rounds-1');
  const cpuChip = panel.buttons.find((b) => b.action === 'cpu-easy');
  assert.equal(rounds.centerY, roundChip.y + roundChip.height / 2);
  assert.equal(cpu.centerY, cpuChip.y + cpuChip.height / 2);
});

test('only button-style labels opt in; titles and message lines keep em-box placement', () => {
  const model = buildQuestMenu('menu', ['Hello there'], {});
  const message = model.ops.find((op) => op.op === 'text' && op.text === 'Hello there');
  assert.equal(message.centerY, undefined);
  const options = buildQuestOptionsPanel({});
  const heading = options.ops.find((op) => op.op === 'text' && op.text === 'Options');
  assert.equal(heading.centerY, undefined);
  for (const op of buildQuestMenuTitle({}).ops) assert.equal(op.centerY, undefined);
});

test('label centring leaves button rectangles and hit targets unchanged', () => {
  for (const page of PAGES) {
    for (const button of questMenuButtons(page)) {
      const frame = questMenuButtonFrame(button);
      assert.equal(questMenuHit(page, frame.position[0], frame.position[1]), button.action);
    }
  }
  for (const button of questOptionsButtons()) {
    const frame = questOptionsButtonFrame(button);
    assert.equal(questOptionsHit(frame.position[0], frame.position[1]), button.action);
  }
  // Main menu geometry pinned so the fix cannot shift buttons.
  assert.deepEqual(
    questMenuButtons('menu').map(({ action, x, y, width, height }) => [
      action,
      x,
      y,
      width,
      height,
    ]),
    [
      ['solo', 48, 48, 520, 156],
      ['tutorial', 648, 48, 520, 156],
      ['exit', 348, 228, 520, 156],
    ]
  );
});

test('both native panel renderers honour label centres and preserve em-box text elsewhere', () => {
  // Options use QuestInput.drawDiagnostics; the main menu uses QuestPanel.
  // Checking only QuestPanel previously let the options labels remain bottom-aligned.
  for (const file of [
    'modules/quest-panel/native/src/main/java/expo/modules/questpanel/QuestPanelModule.kt',
    'modules/quest-input/native/src/main/java/expo/modules/questinput/QuestInputModule.kt',
  ]) {
    const kotlin = source(file);
    assert.match(kotlin, /centerY = op\.optDouble\("centerY", Double\.NaN\)/, file);
    assert.match(kotlin, /getTextBounds\("H", 0, 1, capBounds\)/, file);
    assert.match(kotlin, /centerY \+ capHeight \/ 2f/, file);
    // Text without centerY (HUD, titles, message lines) still uses the em-box top.
    assert.match(kotlin, /y - glyphPaint\.ascent\(\)/, file);
    assert.match(kotlin, /canvas\.drawText\(shown, x, baseline, glyphPaint\)/, file);
  }
});
