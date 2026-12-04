// Deterministic Quest solo fight simulator used by CPU difficulty tests and tuning.
// A scripted Blue player fights the live ArenaController CPU with the exact Quest
// rules, including immediate first-tick Blue contact. Nothing here mocks the CPU.
const { ArenaController } = require('../../src/features/arena-fighter/arena-controller.ts');
const { QUEST_ARENA_RULES } = require('../../src/features/quest-vr/quest-arena-session.ts');
const { questCpuRuleOverlay } = require('../../src/features/quest-vr/quest-tuning.ts');

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const wrap180 = (deg) => ((((deg + 180) % 360) + 360) % 360) - 180;
const facing = (a, b) => (Math.atan2(b.x - a.x, b.z - a.z) * 180) / Math.PI;
const forward = (yaw) => {
  const r = (yaw * Math.PI) / 180;
  return { x: Math.sin(r), z: Math.cos(r) };
};

/**
 * Representative players. `aggressive` approximates the reported headset style: walks in,
 * throws a steady stream of punches, cashes uppercuts and rarely defends.
 * `defensive` reads CPU swings more often. Reaction times stay human (>= 0.18 s).
 */
const PLAYER_STYLES = {
  aggressive: {
    punchGapMin: 0.3,
    punchGapMax: 0.55,
    blockChance: 0.2,
    dodgeChance: 0.05,
    reactionMin: 0.2,
    reactionMax: 0.32,
    aimGain: 9,
    aimMaxDegPerSec: 260,
  },
  defensive: {
    punchGapMin: 0.38,
    punchGapMax: 0.7,
    blockChance: 0.5,
    dodgeChance: 0.15,
    reactionMin: 0.18,
    reactionMax: 0.3,
    aimGain: 9,
    aimMaxDegPerSec: 260,
  },
};

function questRulesFor(difficulty, extra = {}) {
  return { ...QUEST_ARENA_RULES, ...questCpuRuleOverlay(difficulty), ...extra };
}

function simulateQuestFight({
  difficulty = 'easy',
  seed = 1,
  style = 'aggressive',
  maxSeconds = 240,
  dt = 1 / 60,
  rules = {},
} = {}) {
  const player = typeof style === 'string' ? PLAYER_STYLES[style] : style;
  const cpuRandom = mulberry32(seed * 7919 + 17);
  const playerRandom = mulberry32(seed * 104729 + 3);
  const arena = new ArenaController(questRulesFor(difficulty, rules), cpuRandom);
  const token = arena.attachSession(1);
  arena.setLandscape(true);
  arena.setVirtualReady(token, true);
  for (const asset of ['arena', 'blue', 'red']) {
    arena.assetLoaded(token, arena.getSnapshot().placementVersion, asset);
  }
  if (!arena.ready()) throw new Error('simulated arena did not start');

  const stats = {
    difficulty,
    seed,
    seconds: 0,
    winner: null,
    blueHealth: 0,
    redHealth: 0,
    playerAttacks: 0,
    playerHits: 0,
    playerBlocked: 0,
    playerGuardBreaks: 0,
    playerMissed: 0,
    cpuAttacks: 0,
    cpuHits: 0,
    cpuBlockedByPlayer: 0,
    cpuDashes: 0,
    cpuHops: 0,
    cpuGuardRaises: 0,
    cpuGuardSeconds: 0,
    cpuCombos: 0,
  };
  const blue = () => arena.fighters.blue;
  const red = () => arena.fighters.red;
  let aimYaw = facing(blue(), red());
  let nextPunchAt = 0.4;
  let hand = 'R';
  let defense = null;
  let seenRedAttack = null;
  let guardUntil = 0;
  let lastRedMode = red().mode;
  let lastRedDash = null;
  let lastRedAttackAt = -10;
  const countedOutcomes = new Set();
  const tally = (entry) => {
    if (entry.resolution === 'pending' || countedOutcomes.has(entry.id)) return;
    countedOutcomes.add(entry.id);
    if (entry.queueStatus === 'dropped') return;
    if (entry.fighter === 'blue') {
      stats.playerAttacks++;
      if (entry.resolution === 'hit') stats.playerHits++;
      else if (entry.resolution === 'blocked') stats.playerBlocked++;
      else if (entry.resolution === 'guard-break') stats.playerGuardBreaks++;
      else if (entry.resolution === 'missed' || entry.resolution === 'evaded') stats.playerMissed++;
    } else {
      stats.cpuAttacks++;
      if (entry.resolution === 'hit') stats.cpuHits++;
      else if (entry.resolution === 'blocked' || entry.resolution === 'guard-break')
        stats.cpuBlockedByPlayer++;
    }
  };

  const steps = Math.ceil(maxSeconds / dt);
  for (let i = 0; i < steps; i++) {
    const clock = arena.clock;
    const b = blue();
    const r = red();
    const bearing = facing(b, r);
    const diff = wrap180(bearing - aimYaw);
    const step = Math.max(
      -player.aimMaxDegPerSec * dt,
      Math.min(player.aimMaxDegPerSec * dt, diff * (1 - Math.exp(-player.aimGain * dt)))
    );
    aimYaw = wrap180(aimYaw + step);
    arena.setCombatYaw(aimYaw);

    const d = Math.hypot(r.x - b.x, r.z - b.z);
    const reach = arena.rules.reach;
    if (d > reach * 0.85) {
      const dir = { x: (r.x - b.x) / d, z: (r.z - b.z) / d };
      const fwd = forward(b.yaw);
      const left = { x: fwd.z, z: -fwd.x };
      arena.setAnalogMovement({
        advance: dir.x * fwd.x + dir.z * fwd.z,
        strafe: dir.x * left.x + dir.z * left.z,
      });
    } else {
      arena.setAnalogMovement({ advance: 0, strafe: 0 });
    }

    // Defense: react to the visible CPU punch clip with human latency.
    if (r.attack && seenRedAttack !== r.animationId) {
      seenRedAttack = r.animationId;
      const roll = playerRandom();
      if (roll < player.blockChance) {
        defense = {
          kind: 'block',
          at: clock + player.reactionMin + playerRandom() * (player.reactionMax - player.reactionMin),
        };
      } else if (roll < player.blockChance + player.dodgeChance) {
        defense = {
          kind: 'dodge',
          at: clock + player.reactionMin + playerRandom() * (player.reactionMax - player.reactionMin),
        };
      } else defense = null;
    }
    if (defense && clock >= defense.at) {
      if (defense.kind === 'block' && arena.command('block-down')) guardUntil = clock + 0.55;
      if (defense.kind === 'dodge') arena.setHeadEvasion({ duck: true });
      defense = defense.kind === 'dodge' ? { kind: 'dodge-release', at: clock + 0.45 } : null;
    } else if (defense && defense.kind === 'dodge-release' && clock >= defense.at) {
      arena.setHeadEvasion({ duck: false });
      defense = null;
    }
    if (b.guardHeld && clock >= guardUntil) arena.command('block-up');

    if (!b.guardHeld && clock >= nextPunchAt && d <= reach + 0.004) {
      const kind = arena.getSnapshot().blue.uppercutReady ? 'uppercut' : 'punch';
      if (arena.attack(kind, 'blue', undefined, hand)) {
        hand = hand === 'R' ? 'L' : 'R';
        nextPunchAt =
          clock + player.punchGapMin + playerRandom() * (player.punchGapMax - player.punchGapMin);
      }
    }

    arena.tick(token, dt);
    for (const entry of arena.getAttackOutcomes(0)) tally(entry);

    const r2 = red();
    if (r2.mode === 'hop' && lastRedMode !== 'hop') stats.cpuHops++;
    if (r2.mode === 'guard' && lastRedMode !== 'guard') stats.cpuGuardRaises++;
    if (r2.mode === 'guard') stats.cpuGuardSeconds += dt;
    if (r2.dash && !lastRedDash) stats.cpuDashes++;
    if (r2.attack && r2.attack.elapsed <= dt + 1e-6) {
      if (arena.clock - lastRedAttackAt < 0.9) stats.cpuCombos++;
      lastRedAttackAt = arena.clock;
    }
    lastRedMode = r2.mode;
    lastRedDash = r2.dash;
    if (arena.phase !== 'fighting') break;
  }
  const snap = arena.getSnapshot();
  stats.seconds = Math.round(arena.clock * 100) / 100;
  stats.winner = snap.outcome ?? (arena.phase === 'ending' ? arena.outcome : null);
  stats.blueHealth = snap.blue.health;
  stats.redHealth = snap.red.health;
  for (const entry of arena.getAttackOutcomes(0)) tally(entry);
  stats.cpuGuardSeconds = Math.round(stats.cpuGuardSeconds * 100) / 100;
  return stats;
}

function summarize(runs) {
  const n = runs.length;
  const mean = (key) => runs.reduce((sum, run) => sum + run[key], 0) / n;
  const keys = [
    'seconds',
    'blueHealth',
    'redHealth',
    'playerAttacks',
    'playerHits',
    'playerBlocked',
    'playerGuardBreaks',
    'playerMissed',
    'cpuAttacks',
    'cpuHits',
    'cpuBlockedByPlayer',
    'cpuDashes',
    'cpuHops',
    'cpuGuardRaises',
    'cpuGuardSeconds',
    'cpuCombos',
  ];
  const out = { runs: n, playerWins: runs.filter((run) => run.winner === 'blue').length };
  out.cpuWins = runs.filter((run) => run.winner === 'red').length;
  out.timeouts = runs.filter((run) => run.winner === null).length;
  for (const key of keys) out[key] = Math.round(mean(key) * 100) / 100;
  out.damageTaken = Math.round((100 - out.blueHealth) * 100) / 100;
  return out;
}

function runDifficulty(difficulty, { seeds = 12, style = 'aggressive', rules = {} } = {}) {
  const runs = [];
  for (let seed = 1; seed <= seeds; seed++) {
    runs.push(simulateQuestFight({ difficulty, seed, style, rules }));
  }
  return summarize(runs);
}

module.exports = { mulberry32, PLAYER_STYLES, simulateQuestFight, summarize, runDifficulty };
