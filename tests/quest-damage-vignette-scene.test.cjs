const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');
const ts = require('typescript');

const {
  DEFAULT_CALIBRATION,
  menuFrame,
  questHeadCoverPose,
  wrap180,
} = require('../src/features/quest-vr/quest-head-rig.ts');
const { ARENA_LAYOUT } = require('../src/features/arena-fighter/arena-controller.ts');
const { DEFAULT_QUEST_SETTINGS } = require('../src/features/quest-vr/quest-tuning.ts');
const {
  questMenuPanelPose,
  questMenuTitlePose,
} = require('../src/features/quest-vr/quest-menu-compositor.ts');

const repoRoot = path.join(__dirname, '..');
const sceneDir = path.join(repoRoot, 'src/features/quest-vr');
const pngPath = path.join(repoRoot, 'assets/arena/quest/quest-damage-vignette.png');
const PAGES = ['menu', 'ring', 'pause', 'settings', 'result'];

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function readPng(filePath) {
  const png = fs.readFileSync(filePath);
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  let offset = 8;
  let width = 0;
  let height = 0;
  const idat = [];
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.subarray(offset + 4, offset + 8).toString('ascii');
    const data = png.subarray(offset + 8, offset + 8 + length);
    const crc = png.readUInt32BE(offset + 8 + length);
    assert.equal(crc, crc32(Buffer.concat([png.subarray(offset + 4, offset + 8), data])));
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      assert.equal(data[8], 8);
      assert.equal(data[9], 6);
      assert.equal(data[10], 0);
      assert.equal(data[11], 0);
      assert.equal(data[12], 0);
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = 1 + width * 4;
  assert.equal(raw.length, height * stride);
  const pixels = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const row = y * stride;
    assert.equal(raw[row], 0, `row ${y} uses filter 0`);
    raw.copy(pixels, y * width * 4, row + 1, row + stride);
  }
  return { width, height, pixels };
}

test('quest-damage-vignette.png is a 512 RGBA #dc2626 central-FOV feathered vignette', () => {
  const { width, height, pixels } = readPng(pngPath);
  assert.equal(width, 512);
  assert.equal(height, 512);
  const alphaAt = (x, y) => pixels[(y * width + x) * 4 + 3];
  let partial = 0;
  for (let y = 0; y < height; y += 1) {
    const v = (y + 0.5) / height;
    for (let x = 0; x < width; x += 1) {
      const u = (x + 0.5) / width;
      const offset = (y * width + x) * 4;
      assert.equal(pixels[offset], 220, `red ${x},${y}`);
      assert.equal(pixels[offset + 1], 38, `green ${x},${y}`);
      assert.equal(pixels[offset + 2], 38, `blue ${x},${y}`);
      const alpha = pixels[offset + 3];
      if (alpha > 0 && alpha < 255) partial += 1;
      if (u >= 0.34 && u <= 0.66 && v >= 0.34 && v <= 0.66) {
        assert.equal(alpha, 0, `center alpha ${x},${y}`);
      }
      if (u <= 0.19 || u >= 0.81 || v <= 0.19 || v >= 0.81) {
        assert.equal(alpha, 255, `border alpha ${x},${y}`);
      }
    }
  }
  assert.equal(alphaAt(256, 256), 0);
  assert.ok(partial > 10000, `feather uses partial alphas (${partial})`);

  const assertMonotonicFeather = (alphas, label) => {
    for (let i = 0; i < alphas.length - 1; i += 1) {
      const step = alphas[i + 1] - alphas[i];
      assert.ok(Math.abs(step) <= 20, `${label} adjacent step ${i} is ${step}`);
      if (i < 256) {
        assert.ok(step <= 0, `${label} rises toward center at ${i}`);
      } else {
        assert.ok(step >= 0, `${label} falls away from center at ${i}`);
      }
    }
  };
  const row = [];
  const column = [];
  for (let i = 0; i < 512; i += 1) {
    row.push(alphaAt(i, 256));
    column.push(alphaAt(256, i));
  }
  assertMonotonicFeather(row, 'y=256');
  assertMonotonicFeather(column, 'x=256');
});

function baseView(overrides = {}) {
  return {
    page: 'menu',
    mode: null,
    stage: 'lobby',
    phase: null,
    placed: false,
    tracking: false,
    virtualReady: false,
    landscape: true,
    assetsLoaded: 0,
    canReady: false,
    localReady: false,
    acknowledged: false,
    leaving: false,
    paused: false,
    appActive: true,
    pauseCalibration: null,
    menuVisible: true,
    menuButtonAvailable: true,
    message: null,
    token: null,
    placementVersion: null,
    lease: 0,
    transforms: null,
    fighters: null,
    bodyClip: 'IdleAggro',
    animationsRunning: false,
    outcome: null,
    lastReady: null,
    lines: [],
    presentation: 'menu',
    introActive: false,
    combatHud: null,
    settings: DEFAULT_QUEST_SETTINGS,
    ...overrides,
  };
}

function loadScene(t, session, tracker) {
  const states = [];
  const effects = [];
  const refs = [];
  let stateIndex = 0;
  let effectIndex = 0;
  let refIndex = 0;
  const materials = {};
  const presents = [];
  let layerMode = 'shown';
  let compositorSlot = 0;
  const nodeRequire = require;
  const realCompositor = nodeRequire(path.join(sceneDir, 'quest-menu-compositor.ts'));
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
      ViroMaterials: { createMaterials: (defs) => Object.assign(materials, defs) },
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
    './quest-head-tracker.ts': { questHeadTracker: tracker },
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
    './quest-menu-compositor.ts': {
      ...realCompositor,
      createQuestMenuCompositor: () => {
        const slot = compositorSlot === 0 ? 'menu' : 'title';
        compositorSlot += 1;
        return {
          subscribe: () => () => {},
          getSnapshot: () => ({ mode: layerMode, reason: null }),
          present: (spec) => presents.push({ slot, spec }),
          hide: () => presents.push({ slot, hide: true }),
          replay: () => {},
          dispose: () => {},
        };
      },
    },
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
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => {},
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
  t.after(() => {
    for (const effect of effects) effect?.cleanup?.();
  });
  return {
    materials,
    presents,
    render,
    setLayerMode: (mode) => {
      layerMode = mode;
    },
  };
}

test('damage vignette is one smooth quad and every menu page follows menuAnchor', (t) => {
  const scene = fs.readFileSync(path.join(sceneDir, 'quest-arena-scene.native.tsx'), 'utf8');
  assert.match(scene, /quest-damage-vignette\.png/);
  assert.match(scene, /diffuseColor:\s*'#ffffff'/);
  assert.match(scene, /questHeadCoverPose\(sample,\s*2(?:\.0)?\)/);
  assert.match(scene, /width=\{6\.0\}/);
  assert.match(scene, /height=\{5\.6\}/);
  assert.match(scene, /renderingOrder=\{950\}/);
  assert.doesNotMatch(scene, /damageEdgeBars/);
  assert.match(scene, /menuAnchor/);

  const menuAnchor = {
    origin: [0.3, 1.2, -0.4],
    yaw: 33,
    posture: 'standing',
    source: 'system',
    entry: 2,
  };
  const pauseCalibration = {
    origin: [9, 9, 9],
    yaw: 1,
    posture: 'seated',
    source: 'solo',
    entry: 1,
  };
  const headSample = {
    t: 10,
    position: [0.2, 1.6, -0.4],
    forward: [0, 0, -1],
    up: [0, 1, 0],
  };
  const frameCallbacks = [];
  let damageOpacity = 0;
  let view = baseView({ menuAnchor, pauseCalibration });
  const session = {
    subscribe: () => () => {},
    getSnapshot: () => view,
    onFrame: (callback) => {
      frameCallbacks.push(callback);
      return () => {};
    },
    getDamageTintOpacity: () => damageOpacity,
    getIntroOpacity: () => 0,
    getRigBlend: () => 0,
    getLiveTransforms: () => null,
    getMatch: () => null,
    setAppActive: () => {},
    setMenuFocus: () => {},
    setHapticTrigger: () => {},
    setInputState: () => {},
    animationApplied: () => {},
    dispose: () => {},
  };
  const tracker = {
    subscribe: () => () => {},
    getSnapshot: () => ({
      calibration: DEFAULT_CALIBRATION,
      anchor: null,
      status: 'ready',
      message: null,
      sampleHz: 72,
      pose: null,
      outOfBounds: false,
      samplesSeen: 4,
      raw: null,
      referenceResets: 0,
    }),
    getLiveHeadState: () => ({
      calibration: DEFAULT_CALIBRATION,
      sample: headSample,
      referenceResets: 0,
    }),
    onCameraTransform: () => {},
    setRefSpaceEpochSource: () => {},
    dispose: () => {},
  };
  const harness = loadScene(t, session, tracker);
  const tint = harness.materials.questDamageTint;
  assert.equal(tint.diffuseTexture, 'quest-damage-vignette.png');
  assert.equal(tint.diffuseColor, '#ffffff');
  assert.equal(tint.lightingModel, 'Constant');
  assert.equal(tint.blendMode, 'Alpha');
  assert.equal(tint.cullMode, 'None');
  assert.equal(tint.readsFromDepthBuffer, false);
  assert.equal(tint.writesToDepthBuffer, false);

  let nodes = harness.render();
  const vignetteQuads = () =>
    nodes.filter(
      (node) =>
        node.type === 'ViroQuad' &&
        Array.isArray(node.props.materials) &&
        node.props.materials[0] === 'questDamageTint'
    );
  assert.equal(vignetteQuads().length, 1);
  const quad = vignetteQuads()[0];
  assert.equal(quad.props.width, 6.0);
  assert.equal(quad.props.height, 5.6);
  assert.equal(quad.props.renderingOrder, 950);
  assert.equal(
    nodes.some((node) => node.type === 'ViroQuad' && node.props.width === 0.72),
    false
  );
  const quadWrites = [];
  const nodeWrites = [];
  quad.props.ref.current = {
    setNativeProps: (props) => quadWrites.push(props),
  };
  const parent = nodes.find((node) => node.type === 'ViroNode' && node.props.children === quad);
  assert.ok(parent);
  parent.props.ref.current = {
    setNativeProps: (props) => nodeWrites.push(props),
  };
  damageOpacity = 0.42;
  for (const callback of frameCallbacks) callback(0);
  // Props objects are created inside the scene vm, so compare fields rather than prototypes.
  assert.equal(quadWrites.length, 1);
  assert.deepEqual(Object.keys(quadWrites[0]).sort(), ['opacity']);
  assert.equal(quadWrites[0].opacity, 0.42);
  const pose = questHeadCoverPose(headSample, 2);
  assert.ok(pose);
  const transformWrite = nodeWrites.find((props) => props.position && props.rotation);
  assert.ok(transformWrite);
  assert.equal(parent.props.visible, true, 'vignette node stays mounted so the texture uploads');
  assert.equal(
    nodeWrites.some((props) => props.visible === false),
    false
  );
  assert.deepEqual([...transformWrite.position], [...pose.position]);
  assert.deepEqual([...transformWrite.rotation], [...pose.rotation]);

  const latest = (slot) => {
    const entry = harness.presents.filter((item) => item.slot === slot).at(-1);
    if (!entry || entry.hide || !entry.spec) return null;
    return entry.spec;
  };
  for (const page of PAGES) {
    view = baseView({ page, menuAnchor, pauseCalibration, paused: page === 'pause' });
    nodes = harness.render();
    const messageLines = page === 'settings' ? latest('menu').lineCount ?? 1 : 0;
    assert.deepEqual(
      [...latest('menu').pose],
      [...questMenuPanelPose(menuAnchor, page, messageLines).pose]
    );
    if (page === 'pause') {
      assert.equal(latest('title'), null);
    } else {
      assert.deepEqual(
        [...latest('title').pose],
        [...questMenuTitlePose(menuAnchor, page, messageLines).pose]
      );
    }
    const frame = menuFrame(menuAnchor);
    const hitHost = nodes.find(
      (node) =>
        node.type === 'ViroNode' &&
        Array.isArray(node.props.position) &&
        node.props.position[0] === frame.position[0] &&
        node.props.position[1] === frame.position[1] &&
        node.props.position[2] === frame.position[2] &&
        node.props.rotation?.[1] === wrap180(menuAnchor.yaw - 180)
    );
    assert.ok(hitHost, `${page} hitboxes follow menuAnchor`);
  }

  harness.setLayerMode('off');
  view = baseView({ page: 'settings', menuAnchor, pauseCalibration });
  nodes = harness.render();
  assert.ok(
    nodes.some(
      (node) => node.type === 'ViroQuad' && node.props.materials?.[0] === 'questMenuBacking'
    )
  );
  const fallbackFrame = menuFrame(menuAnchor);
  assert.ok(
    nodes.some(
      (node) =>
        node.type === 'ViroNode' &&
        node.props.position?.[0] === fallbackFrame.position[0] &&
        node.props.position?.[2] === fallbackFrame.position[2]
    )
  );

  view = baseView({
    page: 'pause',
    paused: true,
    pauseCalibration,
  });
  nodes = harness.render();
  assert.deepEqual(
    [...latest('menu').pose],
    [...questMenuPanelPose(pauseCalibration, 'pause', false).pose]
  );

  view = baseView({ page: 'menu' });
  nodes = harness.render();
  assert.deepEqual(
    [...latest('menu').pose],
    [...questMenuPanelPose(DEFAULT_CALIBRATION, 'menu', false).pose]
  );
});
