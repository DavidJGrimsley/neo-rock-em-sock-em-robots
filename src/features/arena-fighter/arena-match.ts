import {
  ArenaController,
  ARENA_RULES,
  sanitizeAnalogMovement,
  type ArenaSnapshot,
  type FighterId,
  type Movement,
  type AnalogMovement,
  type HeadEvasionInput,
  type AttackKind,
  type CombatCommand,
  type FighterTransform,
  type ArenaImpact,
  type ArenaAttackOutcome,
} from './arena-controller.ts';
import { ArenaPresentation, type Knockout } from './arena-presentation.ts';
import { interpolateYaw } from './arena-combat-motion.ts';
import { ArenaPrediction } from './arena-prediction.ts';
import {
  AUDIO_BUFFER,
  AUDIO_WATCHDOG,
  playsMainAudio,
  voiceDuration,
  type ArenaAnnouncement,
  type AnnouncementKey,
  type MainAudioSource,
} from './arena-audio-policy.ts';
import {
  DEFAULT_ARENA_TRANSFORM,
  boundedArenaTransform,
  type ArenaTransform,
  type ArenaTransformScope,
} from './arena-transform.ts';
import {
  ARENA_PROTOCOL,
  type ArenaMode,
  type ArenaSpace,
  type MovementStamp,
  type MatchLength,
  type MatchPhase,
  type ArenaPacket,
  type PeerInput,
  type ArenaCommand,
  type ArenaPlacement,
} from './arena-protocol.ts';

type RoundCue = Extract<AnnouncementKey, `round${number}`>;

export interface MatchSnapshot extends ArenaSnapshot {
  finisherRemaining: number;
  mainAudioSource: MainAudioSource;
  announcement: ArenaAnnouncement | null;
  audioAvailable: boolean;
  battleMusicStarted: boolean;
  sharedPlacement: ArenaPlacement | null;
  mode: ArenaMode;
  space: ArenaSpace;
  localFighter: FighterId;
  stage: MatchPhase;
  rounds: MatchLength;
  wins: Record<FighterId, number>;
  /** Round index inside the current match. Rematch resets it. `roundId` stays the lifetime id. */
  matchRound: number;
  countdown: number;
  localReady: boolean;
  peerReady: boolean;
  connected: boolean;
  peerConnected: boolean;
  remotePauseReason: string | null;
  presentationReady: { local: boolean; peer: boolean };
  displayCode: string | null;
  networkMessage: string;
  recoverySeconds: number;
  arenaTransform: ArenaTransform;
  transformLocked: boolean;
  canTransform: boolean;
  pinching: boolean;
  rotating: boolean;
  orientationPaused: boolean;
  localOrientationPaused: boolean;
  uppercutPending: boolean;
  jumpBackPending: boolean;
  punchPending: boolean;
}
export class ArenaMatch {
  readonly round: ArenaController;
  readonly mode: ArenaMode;
  readonly space: ArenaSpace;
  private prediction: ArenaPrediction;
  private movementAck: MovementStamp = { seq: 0, time: 0 };
  private simulationTime = 0;
  private roundTripMs: number | null = null;
  readonly localFighter: FighterId;
  readonly clientId: string;
  session: string;
  placement: ArenaPlacement | null = null;
  private rounds: MatchLength;
  private stage: MatchPhase = 'lobby';
  private resumeStage: MatchPhase = 'fighting';
  private matchId = 1;
  private epoch = 0;
  private wins = { blue: 0, red: 0 };
  private matchRound = 1;
  private countdown = 0;
  private readonly combatRules: typeof ARENA_RULES & {
    victoryFinisher?: boolean;
    hiddenVictor?: FighterId;
    koHoldSeconds?: number;
    resultUnlockSeconds?: number;
    victoryRevealSeconds?: number;
  };
  private mainAudioSource: MainAudioSource;
  private announcement: ArenaAnnouncement | null = null;
  private pendingRoundCue: RoundCue | null = null;
  private audioAvailable = false;
  private audioActive = true;
  private announcementDone: string | null = null;
  private localAudioDoneAt: number | null = null;
  private peerAudioDoneAt: number | null = null;
  private cueSequence = 0;
  private battleMusicStarted = false;
  private knockout: Knockout | null = null;
  private finisherUsed = false;
  private readonly questVictoryFinisher: boolean;
  private presentation: ArenaPresentation | null = null;
  private localReady = false;
  private peer: PeerInput | null = null;
  private remote: ArenaPacket | null = null;
  private connected = false;
  private lastPeerAt = -Infinity;
  private recoveryAt: number | null = null;
  private readyEpoch = 0;
  private seq = 0;
  private serial = 0;
  private ack = 0;
  private pending: ArenaCommand[] = [];
  private localCommands: ArenaCommand[] = [];
  private held = { advance: false, strafeLeft: false, strafeRight: false };
  private analog: AnalogMovement | null = null;
  private listeners = new Set<() => void>();
  private snapshot!: MatchSnapshot;
  private key = '';
  private code: string | null = null;
  private networkMessage = '';
  private disposed = false;
  private appActive = true;
  private landscape = false;
  private orientationRecovering = false;
  private arenaTransform = { ...DEFAULT_ARENA_TRANSFORM };
  private transformLocked = false;
  private pinchStart: number | null = null;
  private rotationStart: number | null = null;
  private previousTransforms: Record<FighterId, FighterTransform> | null = null;
  private transformAt = 0;
  private remoteImpactPauseRemaining = 0;
  private seenImpacts = { blue: 0, red: 0 };
  private appliedAnimations: Partial<Record<FighterId, number>> = {};
  private now: () => number;

  constructor(
    mode: ArenaMode,
    rounds: MatchLength = 3,
    now = () => Date.now(),
    rules: ConstructorParameters<typeof ArenaController>[0] = {},
    mainAudioSource: MainAudioSource = 'host',
    space: ArenaSpace = 'same-space',
    questVictoryFinisher = false
  ) {
    this.questVictoryFinisher = questVictoryFinisher;
    this.mode = mode;
    this.space = space;
    this.combatRules = { ...ARENA_RULES, ...rules } as typeof ARENA_RULES & {
      victoryFinisher?: boolean;
      hiddenVictor?: FighterId;
      koHoldSeconds?: number;
      resultUnlockSeconds?: number;
      victoryRevealSeconds?: number;
    };
    this.prediction = new ArenaPrediction(this.combatRules);
    this.localFighter = mode === 'guest' ? 'red' : 'blue';
    this.rounds = rounds;
    this.mainAudioSource = space === 'remote' ? 'both' : mainAudioSource;
    this.now = now;
    this.clientId = now().toString(36) + '-' + Math.random().toString(36).slice(2);
    this.session = mode === 'guest' ? '' : this.clientId;
    this.round = new ArenaController({
      ...rules,
      cpuEnabled: mode === 'solo' && rules.cpuEnabled !== false,
    });
    this.round.subscribe(() => this.publish());
    this.publish();
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getSnapshot = () => this.snapshot;
  audioStateKey = () =>
    `${this.announcement?.id ?? ''}:${this.announcementDone ?? ''}:${this.audioAvailable}`;
  inputStateKey = () =>
    JSON.stringify([this.held, this.pending.map((c) => c.seq), this.localReady, this.capable()]);
  setAudioAvailable = (available: boolean) => {
    if (this.disposed || this.audioAvailable === available) return;
    this.audioAvailable = available;
    if (!available) this.audioActive = true;
    this.publish();
  };
  setAudioActive = (active: boolean) => {
    if (this.disposed || this.audioActive === active) return;
    this.audioActive = active;
    if (!active) this.interrupt();
    this.checkReadiness();
    this.publish();
  };
  announcementFinished = (id: string) => {
    if (this.disposed || this.announcement?.id !== id || this.announcementDone === id) return;
    this.announcementDone = id;
    this.localAudioDoneAt = this.announcement.elapsed;
    this.publish();
  };
  private beginAnnouncement(key: AnnouncementKey) {
    this.announcement = {
      id: `${this.session}:${this.matchId}:${this.round.getSnapshot().roundId}:${++this.cueSequence}`,
      key,
      elapsed: 0,
      duration: key === 'result' ? voiceDuration('lose') : voiceDuration(key),
    };
    this.announcementDone = null;
    this.localAudioDoneAt = this.peerAudioDoneAt = null;
  }
  private advanceAnnouncement(dt: number) {
    const cue = this.announcement;
    if (!cue) return false;
    cue.elapsed += dt;
    const localRequired = cue.key === 'result' || playsMainAudio(this.mode, this.mainAudioSource);
    const peerRequired =
      this.mode === 'host' &&
      (cue.key === 'result' || playsMainAudio('guest', this.mainAudioSource));
    const fallback = cue.elapsed + 1e-7 >= cue.duration;
    const expired = cue.elapsed + 1e-7 >= cue.duration + AUDIO_WATCHDOG;
    if ((!localRequired || !this.audioAvailable) && fallback)
      this.localAudioDoneAt ??= cue.duration;
    if ((!peerRequired || !this.peer?.audioAvailable) && fallback)
      this.peerAudioDoneAt ??= cue.duration;
    if (expired) {
      this.localAudioDoneAt ??= cue.duration + AUDIO_WATCHDOG;
      this.peerAudioDoneAt ??= cue.duration + AUDIO_WATCHDOG;
    }
    return (
      this.localAudioDoneAt !== null &&
      this.peerAudioDoneAt !== null &&
      cue.elapsed + 1e-7 >=
        Math.max(cue.duration, this.localAudioDoneAt, this.peerAudioDoneAt) + AUDIO_BUFFER
    );
  }
  private resultsUnlocked() {
    return this.countdown <= 1e-7 && this.announcement === null;
  }
  /** Renderer remounts share this cursor; repeated snapshots never replay feedback. */
  takeImpacts(): { fighter: FighterId; impact: ArenaImpact }[] {
    const events: { fighter: FighterId; impact: ArenaImpact }[] = [];
    for (const fighter of ['blue', 'red'] as const) {
      const impact = this.snapshot[fighter].impact;
      if (!impact || impact.id <= this.seenImpacts[fighter]) continue;
      this.seenImpacts[fighter] = impact.id;
      if (this.snapshot.animationsRunning) events.push({ fighter, impact });
    }
    return events;
  }
  takeEvadedHits() {
    return this.round.takeEvadedHits(this.localFighter);
  }
  getAttackOutcomes(sinceId = 0): ArenaAttackOutcome[] {
    return this.round.getAttackOutcomes(sinceId);
  }
  recordQuestGlovePose(
    hand: 'L' | 'R',
    point: readonly [number, number, number],
    capturedNs: number,
    roundId = this.snapshot.roundId,
    epoch: number | null = null
  ) {
    if (this.mode !== 'solo' || roundId !== this.snapshot.roundId) return;
    this.round.recordQuestGlovePose(hand, point, capturedNs, roundId, epoch);
  }
  clearQuestGlovePoses() {
    this.round.clearQuestGlovePoses();
  }
  getQuestCombatTelemetry() {
    return this.round.getQuestCombatTelemetry();
  }
  setCombatYaw = (yaw: number | null, roundId = this.snapshot.roundId, viewYaw = yaw) => {
    if (this.mode !== 'solo' || roundId !== this.snapshot.roundId) return;
    this.round.setCombatYaw(yaw, roundId, this.localFighter, viewYaw);
  };
  getSessionToken = () => this.round.getSessionToken();
  isCurrent(token: number) {
    return !this.disposed && this.getSessionToken() === token;
  }
  setLandscape = (value: boolean) => {
    if (this.landscape === value) return;
    this.landscape = value;
    this.orientationRecovering = !(value && this.round.isVirtualReady());
    this.held = { advance: false, strafeLeft: false, strafeRight: false };
    this.analog = null;
    this.round.clearHeldMovement();
    this.clearGestures();
    this.prediction.clear();
    this.round.setLandscape(value);
    if (
      value &&
      this.getSessionToken() !== null &&
      !this.round.hasNormalTracking() &&
      !this.round.isVirtualReady()
    )
      this.interrupt();
    this.checkReadiness();
    this.publish();
  };
  setAppActive = (active: boolean) => {
    if (this.appActive === active) return;
    this.appActive = active;
    this.round.resetTrackingStability();
    if (!active) {
      this.localReady = false;
      this.clearInput();
      this.interrupt();
    }
    this.publish();
  };
  isAppActive = () => this.appActive;
  isLandscape = () => this.landscape;
  setTracking = (token: number, normal: boolean) => {
    if (!this.isCurrent(token)) return;
    if (!normal) this.clearGestures();
    this.round.setTracking(token, normal);
    if (this.isCurrent(token) && !normal && this.landscape) this.interrupt();
    this.checkReadiness();
  };
  setPlacement = (token: number, placed: boolean) => {
    if (!this.isCurrent(token)) return;
    if (!placed) this.clearGestures();
    this.round.setPlacement(token, placed);
    if (!placed) this.interrupt();
    this.checkReadiness();
  };
  setVirtualReady = (token: number, ready: boolean) => {
    if (!this.isCurrent(token)) return;
    if (!ready) this.clearGestures();
    this.round.setVirtualReady(token, ready);
    if (ready && this.landscape) this.orientationRecovering = false;
    if (this.isCurrent(token) && !ready && this.landscape) this.interrupt();
    this.checkReadiness();
    this.publish();
  };
  attachSession = (id: number) => {
    this.clearGestures();
    this.transformLocked = false;
    return this.round.attachSession(id);
  };
  detachSession = (token: number) => {
    if (!this.isCurrent(token)) return;
    this.presentation?.remounted();
    this.clearGestures();
    this.round.detachSession(token);
    this.interrupt();
    this.checkReadiness();
  };
  assetLoaded = (
    token: number,
    version: number,
    asset: Parameters<ArenaController['assetLoaded']>[2]
  ) => this.round.assetLoaded(token, version, asset);
  assetFailed = (
    token: number,
    version: number,
    asset: Parameters<ArenaController['assetFailed']>[2]
  ) => {
    const result = this.round.assetFailed(token, version, asset);
    if (result) this.interrupt();
    this.checkReadiness();
    return result;
  };
  firstMissingAsset = () => this.round.firstMissingAsset();
  recordFrame = (token: number, dt: number) =>
    this.round.recordFrame(
      token,
      dt,
      this.stage === 'fighting' || this.stage === 'presenting' || !!this.snapshot.preview
    );
  previewClip = (...args: Parameters<ArenaController['previewClip']>) =>
    this.mode === 'solo' && this.stage === 'lobby' && this.round.previewClip(...args);
  stopPreview = () => this.round.stopPreview();
  swapSides = () => {
    if (this.space === 'remote') {
      if (this.canTransform())
        this.changeTransform({ ...this.arenaTransform, yaw: this.arenaTransform.yaw + 180 });
      return;
    }
    if (this.stage === 'lobby' && this.canTransform()) {
      this.localReady = false;
      this.epoch++;
      this.round.swapSides();
      this.publish();
    }
  };
  rotateArena = () => {
    if (!this.canTransform()) return;
    this.changeTransform({ ...this.arenaTransform, yaw: this.arenaTransform.yaw + 90 });
  };
  private localOrientationPause() {
    return !this.landscape || this.orientationRecovering;
  }
  private peerOrientationPause() {
    return this.mode === 'guest'
      ? this.remote?.orientationPaused === true
      : this.mode === 'host' && this.peer?.orientationPaused === true;
  }
  private orientationPause() {
    return this.localOrientationPause() || this.peerOrientationPause();
  }
  private clearGestures() {
    this.pinchStart = this.rotationStart = null;
  }
  canTransform() {
    const round = this.round.getSnapshot();
    return (
      (this.mode !== 'guest' || this.space === 'remote') &&
      ['lobby', 'finished'].includes(this.stage) &&
      !this.transformLocked &&
      !this.localOrientationPause() &&
      round.placed &&
      this.round.isReady() &&
      !round.preview
    );
  }
  private currentTransformScope(scope: ArenaTransformScope) {
    return (
      this.isCurrent(scope.sessionToken) &&
      scope.placementVersion === this.round.getSnapshot().placementVersion &&
      this.canTransform()
    );
  }
  invalidatePlacementReady = () => {
    if (
      (this.mode === 'guest' && this.space !== 'remote') ||
      !['lobby', 'finished'].includes(this.stage)
    )
      return;
    this.localReady = false;
    if (this.space !== 'remote') this.epoch++;
    this.publish();
  };
  setTransformLocked = (locked: boolean) => {
    this.transformLocked = locked;
    if (locked) this.clearGestures();
    this.publish();
  };
  resetSetupTransform = () => {
    if ((this.mode === 'guest' && this.space !== 'remote') || this.stage !== 'lobby') return;
    this.clearGestures();
    this.changeTransform({ ...DEFAULT_ARENA_TRANSFORM });
  };
  repositionSolo = (scope: ArenaTransformScope) => {
    if (this.mode !== 'solo' || !this.currentTransformScope(scope)) return;
    this.clearGestures();
    this.invalidatePlacementReady();
    this.setPlacement(scope.sessionToken, false);
  };
  private changeTransform(value: ArenaTransform) {
    const next = boundedArenaTransform(value);
    if (JSON.stringify(next) === JSON.stringify(this.arenaTransform)) return;
    this.arenaTransform = next;
    this.invalidatePlacementReady();
  }
  setScale = (scope: ArenaTransformScope, value: number) => {
    if (!this.currentTransformScope(scope) || this.pinchStart !== null || !Number.isFinite(value))
      return;
    this.changeTransform({ ...this.arenaTransform, scale: value });
  };
  setYaw = (scope: ArenaTransformScope, value: number) => {
    if (
      !this.currentTransformScope(scope) ||
      this.rotationStart !== null ||
      !Number.isFinite(value)
    )
      return;
    this.changeTransform({ ...this.arenaTransform, yaw: value });
  };
  setHeight = (scope: ArenaTransformScope, value: number) => {
    if (!this.currentTransformScope(scope) || !Number.isFinite(value)) return;
    this.changeTransform({ ...this.arenaTransform, height: value });
  };
  setPosition = (scope: ArenaTransformScope, axis: 'x' | 'y' | 'z', value: number) => {
    if (!this.currentTransformScope(scope) || !Number.isFinite(value)) return;
    if (!['x', 'y', 'z'].includes(axis)) return;
    this.changeTransform({ ...this.arenaTransform, [axis === 'y' ? 'height' : axis]: value });
  };
  pinch = (scope: ArenaTransformScope, gesture: number, factor: number) => {
    if (!this.currentTransformScope(scope) || ![1, 2, 3].includes(gesture)) return;
    if (gesture === 1) {
      this.pinchStart = this.arenaTransform.scale;
      this.invalidatePlacementReady();
    }
    if (this.pinchStart !== null && Number.isFinite(factor) && factor > 0)
      this.changeTransform({ ...this.arenaTransform, scale: this.pinchStart * factor });
    if (gesture === 3) this.pinchStart = null;
    this.publish();
  };
  rotate = (scope: ArenaTransformScope, gesture: number, degrees: number) => {
    if (!this.currentTransformScope(scope) || ![1, 2, 3].includes(gesture)) return;
    if (gesture === 1) {
      this.rotationStart = this.arenaTransform.yaw;
      this.invalidatePlacementReady();
    }
    if (this.rotationStart !== null && Number.isFinite(degrees))
      this.changeTransform({ ...this.arenaTransform, yaw: this.rotationStart - degrees });
    if (gesture === 3) this.rotationStart = null;
    this.publish();
  };
  setSharedPlacement(placement: ArenaPlacement) {
    if (this.mode !== 'guest' && this.stage === 'lobby') {
      this.placement = placement;
      this.localReady = false;
      this.epoch++;
      this.publish();
    }
  }
  setNetwork(connected: boolean, message = '', code = this.code) {
    this.connected = connected;
    if (!connected) this.prediction.clear();
    if (this.stage !== 'abandoned') this.networkMessage = message;
    this.code = code;
    this.checkReadiness();
    this.publish();
  }
  capable() {
    return (
      this.appActive &&
      this.audioActive &&
      this.round.isReady() &&
      (this.mode === 'solo' || this.connected)
    );
  }
  private peerCapable() {
    return (
      this.mode === 'solo' ||
      (this.connected &&
        this.now() - this.lastPeerAt < 1000 &&
        (this.mode === 'guest' ? this.remote?.hostCapable : this.peer?.capable) === true)
    );
  }
  private bothReady() {
    return (
      this.localReady &&
      (this.mode === 'solo' || (!!this.peer?.ready && this.peer.epoch === this.epoch))
    );
  }
  ready = () => {
    if (['intermission', 'finished'].includes(this.stage) && !this.resultsUnlocked()) return false;
    if (
      !this.capable() ||
      !this.peerCapable() ||
      !['lobby', 'paused', 'finished', 'intermission'].includes(this.stage) ||
      (this.stage === 'intermission' && this.mode === 'solo') ||
      this.orientationPause() ||
      this.transformLocked
    )
      return false;
    this.round.stopPreview();
    this.localReady = true;
    this.readyEpoch = this.epoch;
    this.publish();
    return true;
  };
  resume = this.ready;
  rematch = this.ready;
  setMovement = (movement: Movement, held: boolean, roundId = this.snapshot.roundId) => {
    if (roundId !== this.snapshot.roundId) return;
    this.held[movement] =
      held && this.snapshot.phase === 'fighting' && this.snapshot.animationsRunning;
  };
  setAnalogMovement = (input: AnalogMovement | null, roundId = this.snapshot.roundId) => {
    if (roundId !== this.snapshot.roundId) return;
    if (input === null) {
      this.analog = null;
      return;
    }
    const active = this.snapshot.phase === 'fighting' && this.snapshot.animationsRunning;
    this.analog = active ? sanitizeAnalogMovement(input) : { advance: 0, strafe: 0 };
  };
  attack = (kind: AttackKind, roundId = this.snapshot.roundId, preferredHand?: 'L' | 'R') =>
    this.command(kind, roundId, preferredHand);
  block = (held: boolean, roundId = this.snapshot.roundId) =>
    this.command(held ? 'block-down' : 'block-up', roundId);
  jumpBack = (roundId = this.snapshot.roundId) => this.command('jump-back', roundId);
  dash = (direction: AnalogMovement, roundId = this.snapshot.roundId) => {
    if (
      this.mode !== 'solo' ||
      roundId !== this.snapshot.roundId ||
      this.stage !== 'fighting' ||
      !this.snapshot.animationsRunning ||
      !this.capable() ||
      this.orientationPause()
    ) {
      return false;
    }
    return this.round.dash(direction, roundId, this.localFighter);
  };
  cancelDash = () => this.round.cancelDash(this.localFighter);
  setHeadEvasion = (input: HeadEvasionInput | null, roundId = this.snapshot.roundId) => {
    if (this.mode !== 'solo' || roundId !== this.snapshot.roundId) return;
    if (input === null || this.stage !== 'fighting' || !this.snapshot.animationsRunning) {
      this.round.setHeadEvasion(null, roundId, this.localFighter);
      return;
    }
    this.round.setHeadEvasion(input, roundId, this.localFighter);
  };
  private command(kind: CombatCommand, roundId: number, preferredHand?: 'L' | 'R') {
    if (this.round.getFinisherRemaining() > 0 && kind !== 'uppercut') return false;
    if (
      roundId !== this.snapshot.roundId ||
      this.snapshot.phase !== 'fighting' ||
      !this.snapshot.animationsRunning
    )
      return false;
    const f = this.snapshot[this.localFighter],
      queued = [...this.pending, ...this.localCommands];
    const projectedHeld = queued.reduce(
      (held, c) => (c.kind === 'block-down' ? true : c.kind === 'block-up' ? false : held),
      f.guardHeld
    );
    const lowering = queued.some((c) => c.kind === 'block-up') && !projectedHeld;
    if (
      kind === 'block-down' &&
      (!f.canBlock ||
        projectedHeld ||
        queued.some(
          (c) =>
            c.kind === 'uppercut' ||
            c.kind === 'jump-back' ||
            (c.kind === 'punch' && f.punchRecoveryRemaining === 0 && !f.counterpunchBuffered)
        ))
    )
      return false;
    if (
      kind === 'jump-back' &&
      ((!f.canJumpBack && !lowering) || projectedHeld || queued.some((c) => c.kind === 'jump-back'))
    )
      return false;
    if (
      (kind === 'punch' || kind === 'uppercut') &&
      ((!(kind === 'punch' ? f.canPunch : f.canUppercut) && !lowering) || projectedHeld)
    ) {
      this.round.recordDroppedAttack(this.localFighter, kind, preferredHand);
      return false;
    }
    if (kind === 'uppercut' && (!f.uppercutReady || queued.some((c) => c.kind === 'uppercut'))) {
      this.round.recordDroppedAttack(
        this.localFighter,
        kind,
        preferredHand,
        !f.uppercutReady ? 'uppercut-locked' : 'buffer-full'
      );
      return false;
    }
    const queuedAttacks = queued.filter((c) => c.kind === 'punch' || c.kind === 'uppercut');
    if (
      kind === 'punch' &&
      f.punchRecoveryRemaining > 0 &&
      queued.some((c) => c.kind === 'punch')
    ) {
      this.round.recordDroppedAttack(this.localFighter, kind, preferredHand, 'buffer-full');
      return false;
    }
    if (
      kind === 'punch' &&
      queuedAttacks.length >= (f.mode === 'attack' || f.mode === 'guard-exit' || lowering ? 1 : 2)
    ) {
      this.round.recordDroppedAttack(this.localFighter, kind, preferredHand, 'buffer-full');
      return false;
    }
    // Lowering projection must still respect independent recovery and string rest.
    if (kind === 'punch' && (f.punchRestRemaining > 0 || f.punchRecoveryRemaining > 0.15)) {
      this.round.recordDroppedAttack(
        this.localFighter,
        kind,
        preferredHand,
        f.punchRestRemaining > 0 ? 'rest' : 'recovery'
      );
      return false;
    }
    if (this.pending.length >= 32 || this.localCommands.length >= 32) {
      this.interrupt();
      return false;
    }
    const command = {
      seq: ++this.seq,
      epoch: this.epoch,
      matchId: this.matchId,
      roundId,
      kind,
      ...(preferredHand ? { preferredHand } : {}),
    };
    if (this.mode === 'guest') this.pending.push(command);
    else this.localCommands.push(command);
    this.publish();
    return true;
  }
  animationApplied(id: FighterId, animationId: number) {
    this.appliedAnimations[id] = animationId;
    this.presentation?.applied(id, animationId);
  }
  private clearInput() {
    this.prediction.clear(true);
    this.movementAck = { seq: 0, time: 0 };
    this.held = { advance: false, strafeLeft: false, strafeRight: false };
    this.analog = null;
    this.pending = [];
    this.localCommands = [];
    this.round.cancelDash(this.localFighter);
  }
  private active() {
    return ['countdown', 'fighting', 'presenting', 'intermission'].includes(this.stage);
  }
  private checkReadiness() {
    // Orientation is a presentation hold, not a recovery or a new generation.
    // Socket loss/background still interrupt even when a phone is in portrait.
    const connectionLost =
      this.mode !== 'solo' && (!this.connected || this.now() - this.lastPeerAt >= 1000);
    const unavailable =
      !this.appActive ||
      connectionLost ||
      (!this.capable() && !this.localOrientationPause()) ||
      (!this.peerCapable() && !this.peerOrientationPause());
    if (
      ['lobby', 'intermission', 'finished'].includes(this.stage) &&
      this.localReady &&
      unavailable
    ) {
      this.localReady = false;
    }
    if (this.active() && unavailable) this.interrupt();
  }
  interrupt() {
    if (!this.active()) return;
    this.resumeStage = this.stage;
    this.stage = 'paused';
    this.localReady = false;
    this.clearInput();
    this.round.pauseRound();
    this.recoveryAt ??= this.now();
    if (this.mode !== 'guest') this.epoch++;
    this.publish();
  }
  poll = () => {
    if (this.disposed) return;
    this.checkReadiness();
    if (
      this.mode !== 'solo' &&
      this.stage === 'paused' &&
      this.recoveryAt !== null &&
      this.now() - this.recoveryAt >= 30000
    )
      this.abandon('Connection or tracking did not recover. No winner awarded.');
    this.publish();
  };
  abandon(message = 'The other player left. No winner awarded.') {
    this.stage = 'abandoned';
    this.localReady = false;
    this.pendingRoundCue = null;
    this.networkMessage = message;
    this.clearInput();
    this.round.pauseRound();
    this.publish();
  }
  private startCountdown(holdRoundCue: boolean) {
    this.finisherUsed = false;
    this.localReady = false;
    this.clearInput();
    this.epoch++;
    this.matchRound = Math.min(5, this.wins.blue + this.wins.red + 1);
    const cue = `round${this.matchRound}` as RoundCue;
    this.countdown = voiceDuration(cue) + voiceDuration('ready') + AUDIO_BUFFER * 2;
    this.stage = 'countdown';
    this.battleMusicStarted = true;
    this.pendingRoundCue = holdRoundCue ? cue : null;
    if (holdRoundCue) this.announcement = null;
    else this.beginAnnouncement(cue);
  }
  private acceptCommand(command: ArenaCommand, fighter: FighterId) {
    if (
      this.stage !== 'fighting' ||
      command.epoch !== this.epoch ||
      command.matchId !== this.matchId ||
      command.roundId !== this.round.getSnapshot().roundId
    )
      return;
    const rawHand = (command as { preferredHand?: unknown }).preferredHand;
    const safeHand =
      fighter === this.localFighter && (rawHand === 'L' || rawHand === 'R') ? rawHand : undefined;
    this.round.command(command.kind, fighter, command.roundId, safeHand);
  }
  tick = (token: number, dt: number, options?: { holdRoundCue?: boolean }) => {
    if (!this.isCurrent(token) || !Number.isFinite(dt) || dt <= 0 || dt > 0.1) return;
    this.checkReadiness();
    const simulate = !this.orientationPause() && this.capable() && this.peerCapable();
    if (this.mode !== 'guest' && this.stage === 'fighting' && simulate) {
      for (const movement of ['advance', 'strafeLeft', 'strafeRight'] as const) {
        this.round.setMovement(movement, this.held[movement], undefined, 'blue');
        if (this.mode === 'host')
          this.round.setMovement(
            movement,
            this.peer?.epoch === this.epoch && this.peer[movement] === true,
            undefined,
            'red'
          );
      }
      this.round.setAnalogMovement(this.analog, undefined, 'blue');
      for (const command of this.localCommands.splice(0)) this.acceptCommand(command, 'blue');
      for (const command of [...(this.peer?.commands ?? [])].sort((a, b) => a.seq - b.seq)) {
        if (command.seq <= this.ack) continue;
        this.ack = command.seq;
        this.acceptCommand(command, 'red');
      }
    }
    let combatDt = this.round.tick(token, dt, simulate);
    if (this.mode === 'host' && this.stage === 'fighting' && simulate && combatDt > 0) {
      if (this.peer?.epoch === this.epoch) this.movementAck = { ...this.peer.movement };
      this.simulationTime += combatDt;
    }
    if (this.mode === 'guest' && simulate) {
      const pause = Math.min(dt, this.remoteImpactPauseRemaining);
      this.remoteImpactPauseRemaining = Math.max(0, this.remoteImpactPauseRemaining - pause);
      combatDt = dt - pause;
    }
    if (this.space === 'remote' && this.mode === 'guest') {
      if (this.canPredict())
        this.prediction.step(combatDt, this.held, this.snapshot.red.mode === 'guard');
      else this.prediction.clear();
    }
    if (this.landscape && this.orientationRecovering && this.round.isReady())
      this.orientationRecovering = false;
    if (this.orientationPause()) {
      this.analog = null;
      this.round.clearHeldMovement();
    }
    if (this.mode !== 'guest' && simulate) this.advanceMatch(dt, options?.holdRoundCue ?? false);
    // A capped celebration keeps playing behind the result card until its clip ends.
    const settlingCelebration =
      this.combatRules.victoryRevealSeconds !== undefined &&
      (this.stage === 'intermission' || this.stage === 'finished');
    if (
      this.presentation &&
      (this.stage === 'presenting' || settlingCelebration) &&
      simulate &&
      this.round.getSnapshot().impactPauseRemaining === 0
    )
      this.presentation.tick(combatDt);
    this.publish();
  };
  private advanceMatch(dt: number, holdRoundCue: boolean) {
    const round = this.round.getSnapshot();
    const cueAtStart = this.announcement;
    if (this.stage === 'paused' && this.capable() && this.peerCapable() && this.bothReady()) {
      this.stage = this.resumeStage;
      this.recoveryAt = null;
      this.localReady = false;
      this.epoch++;
      this.clearInput();
      if (this.stage === 'fighting' || this.stage === 'presenting') this.round.resume();
    }
    if (this.stage === 'lobby' && this.bothReady()) this.startCountdown(holdRoundCue);
    else if (this.stage === 'finished' && this.bothReady() && this.resultsUnlocked()) {
      this.matchId++;
      this.wins = { blue: 0, red: 0 };
      this.knockout = null;
      this.presentation = null;
      this.round.prepareRound();
      this.startCountdown(holdRoundCue);
    } else if (this.stage === 'countdown') {
      if (this.pendingRoundCue) {
        if (!holdRoundCue) {
          this.beginAnnouncement(this.pendingRoundCue);
          this.pendingRoundCue = null;
        }
        return;
      }
      this.countdown =
        Math.max(
          0,
          (this.announcement?.duration ?? 0) + AUDIO_BUFFER - (this.announcement?.elapsed ?? 0)
        ) +
        (this.announcement?.key.startsWith('round') ? voiceDuration('ready') + AUDIO_BUFFER : 0);
      if (this.advanceAnnouncement(dt)) {
        if (this.announcement?.key.startsWith('round')) this.beginAnnouncement('ready');
        else if (this.round.ready() || this.round.resume()) {
          this.stage = 'fighting';
          this.countdown = 0;
          this.beginAnnouncement('fight');
        }
      }
    } else if (this.stage === 'fighting' && round.outcome) {
      if (
        this.questVictoryFinisher &&
        this.mode === 'solo' &&
        !this.finisherUsed &&
        round.outcome === 'blue' &&
        this.wins.blue + 1 >= Math.ceil(this.rounds / 2) &&
        this.round.getKnockoutAttackKind() !== 'uppercut'
      ) {
        this.finisherUsed = true;
        this.clearInput();
        if (this.round.startVictoryFinisher()) return;
      }
      this.knockout = {
        id: this.matchId + ':' + round.roundId,
        outcome: round.outcome,
        matchVictory:
          round.outcome !== 'draw' && this.wins[round.outcome] + 1 >= Math.ceil(this.rounds / 2),
        launched: (['blue', 'red'] as const).filter((id) => round[id].mode === 'launch'),
        motion: Object.fromEntries(
          (['blue', 'red'] as const).map((id) => [
            id,
            {
              mode:
                round[id].mode === 'launch'
                  ? 'launch'
                  : round[id].mode === 'settling'
                    ? 'settling'
                    : null,
              elapsed: round[id].motionElapsed,
              initialLift: round[id].motionInitialLift,
              lift: this.round.getTransform(id).lift,
            },
          ])
        ) as NonNullable<Knockout['motion']>,
      };
      this.round.setVictoryCelebration(this.knockout.matchVictory);
      this.presentation = new ArenaPresentation(this.knockout, round, this.combatRules);
      for (const id of ['blue', 'red'] as const)
        if (this.appliedAnimations[id] !== undefined)
          this.presentation.applied(id, this.appliedAnimations[id]!);
      this.stage = 'presenting';
      this.clearInput();
    } else if (
      this.stage === 'presenting' &&
      round.phase === 'ended' &&
      this.presentation?.done &&
      (this.mode === 'solo' || this.peer?.presentation === this.knockout?.id)
    ) {
      if (this.knockout!.outcome !== 'draw') this.wins[this.knockout!.outcome as FighterId]++;
      this.stage =
        Math.max(this.wins.blue, this.wins.red) >= Math.ceil(this.rounds / 2)
          ? 'finished'
          : 'intermission';
      this.countdown = this.combatRules.resultUnlockSeconds ?? 2;
      this.localReady = false;
      this.epoch++;
      this.announcement = null;
      if (this.knockout!.outcome !== 'draw') this.beginAnnouncement('result');
    } else if (this.stage === 'intermission' || this.stage === 'finished') {
      this.countdown = Math.max(0, this.countdown - dt);
      if (this.advanceAnnouncement(dt)) this.announcement = null;
      const nextRoundReady =
        this.stage === 'intermission' &&
        this.resultsUnlocked() &&
        (this.mode === 'solo' || this.bothReady());
      if (nextRoundReady && this.round.prepareRound()) {
        this.knockout = null;
        this.presentation = null;
        this.startCountdown(holdRoundCue);
      }
    }
    if (
      this.announcement === cueAtStart &&
      (this.stage === 'fighting' || this.stage === 'presenting') &&
      this.advanceAnnouncement(dt)
    )
      this.announcement = null;
  }
  input(): PeerInput {
    return {
      space: this.space,
      movement: this.prediction.stamp(),
      sentAt: this.now(),
      protocol: ARENA_PROTOCOL,
      clientId: this.clientId,
      session: this.session,
      serial: ++this.serial,
      epoch: this.epoch,
      matchId: this.matchId,
      roundId: this.snapshot.roundId,
      ...this.held,
      commands: [...this.pending],
      capable: this.capable(),
      pauseReason: !this.appActive
        ? 'App interrupted. Return to the arena.'
        : this.capable()
          ? null
          : !this.connected
            ? 'Connection interrupted.'
            : this.round.getSnapshot().message,
      paused: this.stage === 'paused',
      orientationPaused: this.localOrientationPause(),
      ready: this.localReady && this.readyEpoch === this.epoch,
      presentation: this.presentation?.done ? this.knockout!.id : null,
      audioAvailable: this.audioAvailable,
      announcementDone: this.announcementDone,
      leaving: this.disposed || this.stage === 'abandoned',
    };
  }
  packet(): ArenaPacket {
    const packet = {
      movementAck: { ...this.movementAck },
      simulationTime: this.simulationTime,
      echoSentAt: this.peer?.sentAt ?? null,
      mainAudioSource: this.mainAudioSource,
      announcement: this.announcement ? { ...this.announcement } : null,
      audioAvailable: this.audioAvailable,
      battleMusicStarted: this.battleMusicStarted,
      protocol: ARENA_PROTOCOL,
      session: this.session,
      serial: ++this.serial,
      epoch: this.epoch,
      matchId: this.matchId,
      rounds: this.rounds,
      stage: this.stage,
      countdown: this.countdown,
      wins: { ...this.wins },
      round: this.round.getSnapshot(),
      transforms: { blue: this.round.getTransform('blue'), red: this.round.getTransform('red') },
      knockout: this.knockout,
      ack: this.ack,
      hostCapable: this.capable(),
      hostReady: this.localReady,
      orientationPaused: this.orientationPause(),
    };
    return this.space === 'remote'
      ? { ...packet, space: 'remote' }
      : {
          ...packet,
          space: 'same-space',
          placement: this.placement,
          arenaTransform: { ...this.arenaTransform },
        };
  }
  receiveInput(input: PeerInput) {
    if (
      this.mode !== 'host' ||
      input.space !== this.space ||
      this.disposed ||
      this.stage === 'abandoned' ||
      input.session !== this.session ||
      (this.peer && (input.clientId !== this.peer.clientId || input.serial <= this.peer.serial))
    )
      return;
    this.peer = input;
    if (
      this.announcement &&
      input.epoch === this.epoch &&
      input.matchId === this.matchId &&
      input.roundId === this.round.getSnapshot().roundId &&
      input.announcementDone === this.announcement.id
    )
      this.peerAudioDoneAt ??= this.announcement.elapsed;
    if (input.orientationPaused) {
      this.held = { advance: false, strafeLeft: false, strafeRight: false };
      this.analog = null;
      this.round.clearHeldMovement();
    }
    this.lastPeerAt = this.now();
    if (input.leaving) this.abandon();
    else if (input.paused && input.epoch === this.epoch) this.interrupt();
    else this.checkReadiness();
    this.publish();
  }
  receivePacket(packet: ArenaPacket) {
    if (
      this.mode !== 'guest' ||
      packet.space !== this.space ||
      this.stage === 'abandoned' ||
      (this.session && packet.session !== this.session) ||
      (this.remote && packet.serial <= this.remote.serial)
    )
      return;
    // An impact establishes the contact pose; smoothing must not rewind it when hitstop ends.
    this.previousTransforms =
      packet.round.impactPauseRemaining > 0
        ? packet.transforms
        : { blue: this.getTransform('blue'), red: this.getTransform('red') };
    this.transformAt = this.now();
    this.lastPeerAt = this.now();
    if (packet.epoch !== this.epoch || packet.matchId !== this.matchId) {
      this.clearInput();
      this.localReady = false;
    }
    const hostWasPaused = this.remote?.stage === 'paused';
    this.remote = packet;
    if (packet.echoSentAt !== null) this.roundTripMs = Math.max(0, this.now() - packet.echoSentAt);
    this.remoteImpactPauseRemaining = packet.round.impactPauseRemaining;
    this.session = packet.session;
    this.epoch = packet.epoch;
    this.matchId = packet.matchId;
    this.rounds = packet.rounds;
    this.mainAudioSource = packet.mainAudioSource;
    this.battleMusicStarted = packet.battleMusicStarted;
    if (packet.announcement?.id !== this.announcement?.id) {
      this.announcementDone = null;
      this.localAudioDoneAt = null;
    }
    this.announcement = packet.announcement ? { ...packet.announcement } : null;
    this.wins = packet.wins;
    this.countdown = packet.countdown;
    if (packet.space === 'same-space') {
      this.placement = packet.placement;
      this.arenaTransform = { ...packet.arenaTransform };
    }
    if (packet.orientationPaused) {
      this.held = { advance: false, strafeLeft: false, strafeRight: false };
      this.analog = null;
    }
    if (packet.stage === 'abandoned' && !this.networkMessage)
      this.networkMessage = 'Match ended. No winner awarded.';
    // The guest cannot overrule a local interruption with an older host packet.
    if (packet.stage === 'paused') {
      this.stage = 'paused';
      this.recoveryAt ??= this.now();
    } else if (
      packet.stage === 'abandoned' ||
      this.stage !== 'paused' ||
      (hostWasPaused && this.capable())
    ) {
      this.stage = packet.stage;
      this.recoveryAt = null;
    }
    this.pending = this.pending.filter((command) => command.seq > packet.ack);
    if (packet.knockout && packet.knockout.id !== this.knockout?.id) {
      this.knockout = packet.knockout;
      this.presentation = new ArenaPresentation(packet.knockout, packet.round);
      for (const id of ['blue', 'red'] as const)
        if (this.appliedAnimations[id] !== undefined)
          this.presentation.applied(id, this.appliedAnimations[id]!);
    } else if (!packet.knockout) {
      this.knockout = null;
      this.presentation = null;
    }
    this.checkReadiness();
    if (this.space === 'remote')
      this.prediction.reconcile(
        packet.transforms,
        packet.movementAck,
        packet.simulationTime,
        !this.canPredict() ||
          packet.round.impactPauseRemaining > 0 ||
          packet.round.blue.impact?.id !== this.snapshot.blue.impact?.id ||
          packet.round.red.impact?.id !== this.snapshot.red.impact?.id
      );
    this.publish();
  }
  private canPredict() {
    return (
      this.space === 'remote' &&
      this.mode === 'guest' &&
      !!this.remote &&
      this.stage === 'fighting' &&
      this.capable() &&
      this.peerCapable() &&
      !this.orientationPause() &&
      this.remoteImpactPauseRemaining === 0 &&
      this.pending.length === 0 &&
      ['idle', 'walk', 'guard', 'guard-exit'].includes(this.remote.round.red.mode)
    );
  }
  predictionDiagnostics = () => ({
    ...this.prediction.diagnostics(),
    roundTripMs: this.roundTripMs,
  });
  getTransform = (id: FighterId): FighterTransform => {
    const target =
      this.mode === 'guest' && this.remote
        ? this.remote.transforms[id]
        : this.round.getTransform(id);
    if (id === 'red' && this.space === 'remote' && this.mode === 'guest') {
      const predicted = this.canPredict() ? (this.prediction.get() ?? target) : target;
      return this.presentation ? { ...predicted, lift: this.presentation.get(id).lift } : predicted;
    }
    const previous = this.previousTransforms?.[id];
    const t = Math.min(1, (this.now() - this.transformAt) / 50);
    const transform =
      this.mode === 'guest' &&
      previous &&
      this.stage === 'fighting' &&
      !this.orientationPause() &&
      this.remoteImpactPauseRemaining === 0
        ? {
            ...target,
            x: previous.x + (target.x - previous.x) * t,
            z: previous.z + (target.z - previous.z) * t,
            yaw: ['attack', 'hop', 'settling', 'launch', 'landing'].includes(
              this.remote?.round[id].mode ?? ''
            )
              ? target.yaw
              : interpolateYaw(previous.yaw, target.yaw, t),
            lift: ['launch', 'hop', 'settling'].includes(this.remote?.round[id].mode ?? '')
              ? previous.lift + (target.lift - previous.lift) * t
              : target.lift,
          }
        : target;
    return this.presentation ? { ...transform, lift: this.presentation.get(id).lift } : transform;
  };
  dispose = () => {
    this.disposed = true;
    this.pendingRoundCue = null;
    this.clearInput();
    this.round.dispose();
  };
  private publish() {
    const local = this.round.getSnapshot();
    const combat = this.mode === 'guest' && this.remote ? this.remote.round : local;
    const capable = this.capable();
    const peerConnected =
      this.mode === 'solo' || (this.connected && this.now() - this.lastPeerAt < 1000);
    const remotePauseReason =
      this.mode === 'solo'
        ? null
        : !peerConnected
          ? 'Opponent connection interrupted.'
          : this.mode === 'guest'
            ? this.remote?.hostCapable
              ? null
              : (this.remote?.round.message ?? 'Waiting for the host.')
            : (this.peer?.pauseReason ?? null);
    const orientationPaused = this.orientationPause();
    const canAct = this.stage === 'fighting' && capable && this.peerCapable() && !orientationPaused;
    const fighter = (id: FighterId) => {
      const pose = this.presentation?.get(id);
      return pose
        ? { ...combat[id], mode: pose.mode, clip: pose.clip, animationId: pose.animationId }
        : combat[id];
    };
    const resultsVisible =
      ['intermission', 'finished'].includes(this.stage) && this.presentation?.done === true;
    const message =
      this.stage === 'abandoned'
        ? this.networkMessage
        : (!local.placed && !this.round.isVirtualReady()) || !this.round.isReady()
          ? local.message
          : this.stage === 'paused'
            ? this.mode === 'solo'
              ? 'Match paused. Press Resume when ready.'
              : 'Match paused. Both players must Resume.'
            : this.stage === 'lobby'
              ? this.mode !== 'solo' && !this.peerCapable()
                ? this.space === 'remote'
                  ? 'Waiting for your opponent to place their arena.'
                  : 'Waiting for the other player to align the arena.'
                : 'Press Ready when you can see the arena.'
              : this.stage === 'finished' && resultsVisible
                ? 'Match complete'
                : '';
    const next: MatchSnapshot = {
      finisherRemaining: this.round.getFinisherRemaining(),
      mainAudioSource: this.mainAudioSource,
      announcement: this.announcement ? { ...this.announcement } : null,
      audioAvailable: this.audioAvailable,
      battleMusicStarted: this.battleMusicStarted,
      ...local,
      sharedPlacement: this.placement,
      arenaTransform: { ...this.arenaTransform },
      transformLocked: this.transformLocked,
      canTransform: this.canTransform(),
      pinching: this.pinchStart !== null,
      rotating: this.rotationStart !== null,
      orientationPaused,
      localOrientationPaused: this.localOrientationPause(),
      uppercutPending: [...this.pending, ...this.localCommands].some(
        (command) => command.kind === 'uppercut'
      ),
      jumpBackPending: [...this.pending, ...this.localCommands].some((c) => c.kind === 'jump-back'),
      punchPending:
        combat[this.localFighter].punchRecoveryRemaining > 0 &&
        [...this.pending, ...this.localCommands].some((c) => c.kind === 'punch'),
      blue: fighter('blue'),
      red: fighter('red'),
      roundId: combat.roundId,
      impactPauseRemaining:
        this.mode === 'guest' ? this.remoteImpactPauseRemaining : combat.impactPauseRemaining,
      arenaYaw: this.arenaTransform.yaw,
      blueStartsLeft: combat.blueStartsLeft,
      outcome: resultsVisible ? (this.knockout?.outcome ?? null) : null,
      phase:
        this.stage === 'lobby'
          ? 'setup'
          : this.stage === 'fighting'
            ? 'fighting'
            : this.stage === 'presenting'
              ? 'ending'
              : this.stage === 'paused'
                ? 'paused'
                : 'ended',
      animationsRunning:
        capable &&
        this.peerCapable() &&
        !orientationPaused &&
        this.stage !== 'paused' &&
        this.stage !== 'abandoned',
      canAttack:
        canAct && (combat[this.localFighter].canPunch || combat[this.localFighter].canUppercut),
      canReady:
        (this.stage === 'lobby' || this.resultsUnlocked()) &&
        (this.stage === 'lobby' || (this.stage === 'intermission' && this.mode !== 'solo')) &&
        capable &&
        this.peerCapable() &&
        !this.localReady &&
        !this.transformLocked &&
        !orientationPaused,
      canResume: capable && this.peerCapable() && !this.localReady && !orientationPaused,
      canRematch:
        this.resultsUnlocked() &&
        capable &&
        this.peerCapable() &&
        resultsVisible &&
        this.stage === 'finished' &&
        !this.transformLocked &&
        !orientationPaused &&
        !this.localReady,
      message,
      mode: this.mode,
      space: this.space,
      localFighter: this.localFighter,
      stage: this.stage,
      rounds: this.rounds,
      wins: { ...this.wins },
      matchRound:
        this.mode === 'guest'
          ? Math.min(5, Math.max(1, this.wins.blue + this.wins.red + 1))
          : this.matchRound,
      countdown: Math.ceil(this.countdown),
      localReady: this.localReady,
      peerReady:
        this.mode === 'solo' ||
        (this.mode === 'host'
          ? !!this.peer?.ready && this.peer.epoch === this.epoch
          : !!this.remote?.hostReady),
      connected: this.mode === 'solo' || this.connected,
      peerConnected,
      remotePauseReason,
      presentationReady: {
        local: this.presentation?.done ?? false,
        peer:
          this.mode === 'solo' ||
          (this.mode === 'host'
            ? !!this.knockout && this.peer?.presentation === this.knockout.id
            : this.stage === 'intermission' || this.stage === 'finished'),
      },
      displayCode: this.code,
      networkMessage: this.networkMessage,
      recoverySeconds:
        this.recoveryAt === null
          ? 30
          : Math.max(0, Math.ceil((30000 - this.now() + this.recoveryAt) / 1000)),
    };
    const key = JSON.stringify(next);
    if (key === this.key) return;
    this.key = key;
    this.snapshot = next;
    this.listeners.forEach((listener) => listener());
  }
}
