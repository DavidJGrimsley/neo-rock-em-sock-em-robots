const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const { DEFAULT_CALIBRATION } = require('../src/features/quest-vr/quest-head-rig.ts');
const { ARENA_LAYOUT } = require('../src/features/arena-fighter/arena-controller.ts');
const { DEFAULT_QUEST_SETTINGS } = require('../src/features/quest-vr/quest-tuning.ts');

const repoRoot = path.join(__dirname, '..');
const sceneDir = path.join(repoRoot, 'src/features/quest-vr');

function loadScene(t, session) {
  const states = [];
  const effects = [];
  const refs = [];
  let stateIndex = 0;
  let effectIndex = 0;
  let refIndex = 0;
  let rafSeq = 1;
  const pendingRafs = new Map();
  const trackerSnapshot = {
    calibration: DEFAULT_CALIBRATION,
    anchor: { x: 0, z: 0.095, yaw: 180 },
    status: 'ready',
    message: null,
    sampleHz: 72,
    pose: null,
    outOfBounds: false,
    samplesSeen: 10,
    raw: null,
    referenceResets: 0,
  };
  const nodeRequire = require;
  const mocks = {
    react: {
      memo: (component) => component,
      useCallback: (callback) => callback,
      useState: (initial) => {
        const idx = stateIndex++;
        if (!(idx in states)) states[idx] = typeof initial === 'function' ? initial() : initial;
        return [
          states[idx],
          (value) => {
            states[idx] = typeof value === 'function' ? value(states[idx]) : value;
          },
        ];
      },
      useEffect: (effect, deps) => {
        const idx = effectIndex++;
        const prev = effects[idx];
        const changed =
          !prev ||
          !deps ||
          !prev.deps ||
          deps.length !== prev.deps.length ||
          deps.some((dep, index) => !Object.is(dep, prev.deps[index]));
        if (changed) {
          prev?.cleanup?.();
          effects[idx] = { deps, cleanup: effect() };
        }
      },
      useMemo: (fn) => fn(),
      useRef: (initial) => {
        const idx = refIndex++;
        if (!(idx in refs)) refs[idx] = { current: initial };
        return refs[idx];
      },
      useSyncExternalStore: (_, get) => get(),
    },
    'react/jsx-runtime': {
      jsx: (type, props, key) => ({ type, props: props ?? {}, key }),
      jsxs: (type, props, key) => ({ type, props: props ?? {}, key }),
      Fragment: 'Fragment',
    },
    'expo-asset': {
      Asset: {
        fromModule: (id) => ({
          uri: `file:///${id}`,
          localUri: `file:///${id}`,
          hash: 'h',
          type: 'png',
        }),
      },
    },
    '@reactvision/react-viro': {
      Viro3DObject: 'Viro3DObject',
      ViroAmbientLight: 'ViroAmbientLight',
      ViroDirectionalLight: 'ViroDirectionalLight',
      ViroMaterials: { createMaterials: () => {} },
      ViroNode: 'ViroNode',
      ViroQuad: 'ViroQuad',
      ViroScene: 'ViroScene',
      ViroSkyBox: 'ViroSkyBox',
      ViroText: 'ViroText',
    },
    '../arena-fighter/arena-controller.ts': { ARENA_LAYOUT },
    '../../../assets/arena/Fight_Arena.glb': 'arena.glb',
    '../../../assets/arena/Mike_Player1_Blue_Combat_AR.glb': 'blue.glb',
    '../../../assets/arena/Mike_Player2_RedOrange_Combat_AR.glb': 'red.glb',
    '../../../assets/arena/quest/quest-blue-body.glb': 'quest-body.glb',
    '../../../assets/arena/quest/quest-blue-upper-left.glb': 'quest-upper-left.glb',
    '../../../assets/arena/quest/quest-blue-upper-right.glb': 'quest-upper-right.glb',
    '../../../assets/arena/quest/quest-blue-forearm-left.glb': 'quest-forearm-left.glb',
    '../../../assets/arena/quest/quest-blue-forearm-right.glb': 'quest-forearm-right.glb',
    '../../../assets/arena/quest/quest-blue-hand-left.glb': 'quest-hand-left.glb',
    '../../../assets/arena/quest/quest-blue-hand-right.glb': 'quest-hand-right.glb',
    '../../../assets/arena/quest/quest-damage-vignette.png': 'quest-damage-vignette.png',
    '../../../assets/arena/ui/ArenaNotoSans.ttf': 'sans.ttf',
    '../../../assets/arena/ui/ArenaNotoSansSemibold.ttf': 'sans-semibold.ttf',
    '../../../assets/arena/ui/quest-lettering/neo.png': 'neo.png',
    '../../../assets/arena/ui/quest-lettering/rock.png': 'rock.png',
    '../../../assets/arena/ui/quest-lettering/robots.png': 'robots.png',
    '../../../modules/quest-panel/src/index.ts': {
      questPanelAvailable: () => false,
      questPanelNative: null,
    },
    '../../../modules/quest-input/src/index.ts': {
      questRigSyncAvailable: () => false,
      questInputNative: null,
    },
    './quest-arena-session.ts': { createQuestArenaSession: () => session },
    './quest-head-tracker.ts': {
      questHeadTracker: {
        subscribe: () => () => {},
        getSnapshot: () => trackerSnapshot,
        getLiveHeadState: () => ({
          calibration: DEFAULT_CALIBRATION,
          sample: null,
          referenceResets: 0,
        }),
        onCameraTransform: () => {},
        setRefSpaceEpochSource: () => {},
        dispose: () => {},
      },
    },
    './quest-runtime-store.ts': {
      questRuntime: {
        getSnapshot: () => ({ status: 'immersive', appActive: true }),
        subscribe: () => () => {},
        sceneMounted: () => {},
        sceneUnmounted: () => {},
        exitRequested: () => {},
      },
    },
    './quest-input-visualizer.native.tsx': {
      createSceneQuestInputSource: () => ({
        start: () => {},
        stop: () => {},
        subscribe: () => () => {},
        getSnapshot: () => null,
        onSample: () => () => {},
      }),
      QuestDiagnosticsPanel: 'QuestDiagnosticsPanel',
      QuestInputMarkers: 'QuestInputMarkers',
    },
    './quest-arena-audio.native.ts': { useQuestArenaAudio: () => {} },
    './quest-diagnostics-layout.ts': { questDiagLayerMaterials: () => ({}) },
  };

  const compiled = ts.transpileModule(
    fs.readFileSync(path.join(sceneDir, 'quest-arena-scene.native.tsx'), 'utf8'),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022,
      },
    }
  ).outputText;
  const mod = { exports: {} };
  vm.runInNewContext(compiled, {
    module: mod,
    exports: mod.exports,
    console: { ...console, warn: () => {}, error: () => {}, log: () => {} },
    Date,
    setTimeout: () => 0,
    clearTimeout: () => {},
    requestAnimationFrame: (callback) => {
      const id = rafSeq++;
      pendingRafs.set(id, callback);
      return id;
    },
    cancelAnimationFrame: (id) => pendingRafs.delete(id),
    require: (name) => {
      if (name in mocks) return mocks[name];
      if (name.startsWith('.')) return nodeRequire(path.join(sceneDir, name));
      return nodeRequire(name);
    },
  });

  const collect = (node, out = []) => {
    if (!node || typeof node !== 'object') return out;
    if (Array.isArray(node)) {
      for (const child of node) collect(child, out);
      return out;
    }
    out.push(node);
    if (typeof node.type === 'function') collect(node.type(node.props), out);
    collect(node.props?.children, out);
    return out;
  };
  const render = () => {
    stateIndex = 0;
    effectIndex = 0;
    refIndex = 0;
    return collect(mod.exports.default());
  };
  const flushRafs = () => {
    const queued = [...pendingRafs];
    pendingRafs.clear();
    for (const [, callback] of queued) callback();
  };
  t.after(() => {
    for (const effect of effects) effect?.cleanup?.();
    pendingRafs.clear();
  });
  return { render, flushRafs, pendingRafs };
}

function fighterView(overrides = {}) {
  return {
    page: 'ring',
    mode: 'solo',
    stage: 'fighting',
    phase: 'fighting',
    placed: true,
    tracking: true,
    virtualReady: true,
    landscape: true,
    assetsLoaded: 3,
    canReady: true,
    localReady: true,
    acknowledged: true,
    leaving: false,
    paused: false,
    appActive: true,
    pauseCalibration: null,
    menuVisible: false,
    menuButtonAvailable: true,
    message: null,
    token: 1,
    placementVersion: 1,
    lease: 1,
    transforms: {
      blue: { x: 0, z: 0.095, yaw: 180, lift: 0 },
      red: { x: 0, z: -0.095, yaw: 0, lift: 0 },
    },
    fighters: {
      blue: { clip: 'IdleAggro', animationId: 1 },
      red: { clip: 'IdleAggro', animationId: 1 },
    },
    bodyClip: 'IdleAggro',
    animationsRunning: false,
    outcome: null,
    lastReady: null,
    lines: [],
    presentation: 'side',
    introActive: false,
    combatHud: null,
    settings: DEFAULT_QUEST_SETTINGS,
    ...overrides,
  };
}

test('fighter clips use a two-step pause/resume handoff and never a delay', (t) => {
  const scene = fs.readFileSync(
    path.join(repoRoot, 'src/features/quest-vr/quest-arena-scene.native.tsx'),
    'utf8'
  );
  assert.doesNotMatch(scene, /delay:\s*1/);

  const applied = [];
  let view = fighterView();
  const session = {
    subscribe: () => () => {},
    getSnapshot: () => view,
    onFrame: () => () => {},
    getDamageTintOpacity: () => 0,
    getIntroOpacity: () => 0,
    getRigBlend: () => 0,
    getLiveTransforms: () => null,
    getMatch: () => null,
    setAppActive: () => {},
    setMenuFocus: () => {},
    setHapticTrigger: () => {},
    setInputState: () => {},
    animationApplied: (id, animationId) => applied.push({ id, animationId }),
    dispose: () => {},
    assetLoaded: () => {},
    assetFailed: () => {},
  };
  const { render, flushRafs, pendingRafs } = loadScene(t, session);
  const writes = { blue: [], red: [] };
  const attach = (nodes) => {
    for (const id of ['blue', 'red']) {
      const model = nodes.find(
        (node) => node.type === 'Viro3DObject' && node.props.source === `${id}.glb`
      );
      assert.ok(model, `${id} model`);
      model.props.ref.current = {
        setNativeProps: (props) => {
          if (props.animation) writes[id].push(props.animation);
        },
      };
    }
  };
  const clipOf = (id) => writes[id].map((animation) => ({ ...animation }));
  const noDelay = (animation) => assert.equal(Object.hasOwn(animation, 'delay'), false);

  attach(render());
  view = fighterView({ animationsRunning: true });
  render();
  for (const id of ['blue', 'red']) {
    assert.deepEqual(clipOf(id), [
      { name: 'IdleAggro', loop: true, run: true, interruptible: false },
    ]);
    clipOf(id).forEach(noDelay);
  }
  assert.equal(pendingRafs.size, 2);
  assert.deepEqual(applied, []);

  flushRafs();
  for (const id of ['blue', 'red']) {
    assert.deepEqual(clipOf(id).at(-1), {
      name: 'IdleAggro',
      loop: true,
      run: true,
      interruptible: true,
    });
    clipOf(id).forEach(noDelay);
  }
  assert.deepEqual(applied, [
    { id: 'blue', animationId: 1 },
    { id: 'red', animationId: 1 },
  ]);

  applied.length = 0;
  for (const id of ['blue', 'red']) writes[id].length = 0;
  view = fighterView({
    animationsRunning: true,
    fighters: {
      blue: { clip: 'WalkForward', animationId: 2 },
      red: { clip: 'WalkForward', animationId: 2 },
    },
  });
  render();
  assert.equal(pendingRafs.size, 0);
  for (const id of ['blue', 'red']) {
    assert.deepEqual(clipOf(id), [
      { name: 'WalkForward', loop: true, run: true, interruptible: true },
    ]);
    clipOf(id).forEach(noDelay);
  }
  assert.deepEqual(applied, [
    { id: 'blue', animationId: 2 },
    { id: 'red', animationId: 2 },
  ]);

  applied.length = 0;
  for (const id of ['blue', 'red']) writes[id].length = 0;
  view = fighterView({
    animationsRunning: false,
    fighters: {
      blue: { clip: 'HitFront', animationId: 3 },
      red: { clip: 'HitFront', animationId: 3 },
    },
  });
  render();
  assert.equal(pendingRafs.size, 0);
  assert.deepEqual(applied, []);
  for (const id of ['blue', 'red']) {
    assert.deepEqual(clipOf(id), [
      { name: 'WalkForward', loop: true, run: false, interruptible: false },
    ]);
    assert.equal(
      clipOf(id).some((animation) => animation.name === 'HitFront'),
      false
    );
  }

  view = fighterView({
    animationsRunning: true,
    fighters: {
      blue: { clip: 'HitFront', animationId: 3 },
      red: { clip: 'HitFront', animationId: 3 },
    },
  });
  render();
  assert.equal(pendingRafs.size, 2);
  assert.deepEqual(applied, []);
  for (const id of ['blue', 'red']) {
    assert.deepEqual(clipOf(id).at(-1), {
      name: 'WalkForward',
      loop: true,
      run: true,
      interruptible: false,
    });
  }
  flushRafs();
  for (const id of ['blue', 'red']) {
    assert.deepEqual(clipOf(id).at(-1), {
      name: 'HitFront',
      loop: false,
      run: true,
      interruptible: true,
    });
    clipOf(id).forEach(noDelay);
  }
  assert.deepEqual(applied, [
    { id: 'blue', animationId: 3 },
    { id: 'red', animationId: 3 },
  ]);

  applied.length = 0;
  for (const id of ['blue', 'red']) writes[id].length = 0;
  view = fighterView({
    animationsRunning: false,
    fighters: {
      blue: { clip: 'HitFront', animationId: 3 },
      red: { clip: 'HitFront', animationId: 3 },
    },
  });
  render();
  view = fighterView({
    animationsRunning: true,
    fighters: {
      blue: { clip: 'HitFront', animationId: 3 },
      red: { clip: 'HitFront', animationId: 3 },
    },
  });
  render();
  assert.equal(pendingRafs.size, 0);
  flushRafs();
  for (const id of ['blue', 'red']) {
    assert.deepEqual(clipOf(id), [
      { name: 'HitFront', loop: false, run: false, interruptible: false },
      { name: 'HitFront', loop: false, run: true, interruptible: false },
    ]);
  }
  assert.deepEqual(applied, []);

  for (const id of ['blue', 'red']) writes[id].length = 0;
  view = fighterView({
    animationsRunning: false,
    fighters: {
      blue: { clip: 'HitFront', animationId: 3 },
      red: { clip: 'HitFront', animationId: 3 },
    },
  });
  render();
  view = fighterView({
    animationsRunning: true,
    fighters: {
      blue: { clip: 'Defeat', animationId: 4 },
      red: { clip: 'Defeat', animationId: 4 },
    },
  });
  render();
  assert.equal(pendingRafs.size, 2);
  view = fighterView({
    animationsRunning: false,
    fighters: {
      blue: { clip: 'Defeat', animationId: 4 },
      red: { clip: 'Defeat', animationId: 4 },
    },
  });
  render();
  assert.equal(pendingRafs.size, 0, 'pause cancels the queued clip switch');
  flushRafs();
  for (const id of ['blue', 'red']) {
    assert.deepEqual(clipOf(id).at(-1), {
      name: 'HitFront',
      loop: false,
      run: false,
      interruptible: false,
    });
    assert.equal(
      clipOf(id).some((animation) => animation.name === 'Defeat'),
      false
    );
  }
  assert.deepEqual(applied, []);

  view = fighterView({
    animationsRunning: true,
    lease: 2,
    fighters: {
      blue: { clip: 'Defeat', animationId: 4 },
      red: { clip: 'Defeat', animationId: 4 },
    },
  });
  render();
  assert.equal(pendingRafs.size, 2);
  view = fighterView({
    animationsRunning: true,
    lease: 3,
    fighters: {
      blue: { clip: 'Jab', animationId: 5 },
      red: { clip: 'Jab', animationId: 5 },
    },
  });
  render();
  assert.equal(pendingRafs.size, 2, 'lease change replaces the queued frame');
  flushRafs();
  assert.deepEqual(applied, [
    { id: 'blue', animationId: 5 },
    { id: 'red', animationId: 5 },
  ]);
  for (const id of ['blue', 'red']) {
    assert.deepEqual(clipOf(id).at(-1), {
      name: 'Jab',
      loop: false,
      run: true,
      interruptible: true,
    });
    clipOf(id).forEach(noDelay);
  }
});
