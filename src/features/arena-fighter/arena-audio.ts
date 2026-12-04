import type { ArenaMatch } from './arena-match.ts';
import {
  AUDIO_BUFFER,
  AUDIO_WATCHDOG,
  announcementVoice,
  playsMainAudio,
  voiceDuration,
  type VoiceKey,
} from './arena-audio-policy.ts';

export type AudioAssetKey = VoiceKey | 'menu' | 'battle';
export type ArenaVoiceMode = 'dedicated' | 'serialized';
export interface ArenaAudioOptions {
  voiceMode?: ArenaVoiceMode;
  onDiagnostic?: (message: string) => void;
}
export interface AudioPlaybackStatus {
  didJustFinish: boolean;
  currentTime: number;
  error: string | null;
  playbackState?: string;
}
const PERSISTENT_KEYS = ['menu', 'battle'] as const;
const VOICE_KEYS = [
  'title',
  'ready',
  'fight',
  'win',
  'lose',
  'round1',
  'round2',
  'round3',
  'round4',
  'round5',
] as const;
const ALL_KEYS = [...PERSISTENT_KEYS, ...VOICE_KEYS] as const;
function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
function normalizePlaybackState(playbackState: string) {
  return playbackState === 'STATE_ENDED' || playbackState.toLowerCase() === 'ended'
    ? 'ended'
    : playbackState;
}
export interface AudioPlayerPort {
  volume: number;
  loop: boolean;
  playing: boolean;
  isLoaded: boolean;
  play(): void;
  pause(): void;
  seekTo(seconds: number): Promise<void>;
  release(): void;
  addListener(
    event: 'playbackStatusUpdate',
    listener: (status: AudioPlaybackStatus) => void
  ): { remove(): void };
}
interface VoicePlayback {
  id: string;
  key: VoiceKey;
  elapsed: number;
  doneAt: number | null;
  preparing: boolean;
  prepared: boolean;
  started: boolean;
  failed: boolean;
  allowUnloadedPlay?: boolean;
}

/** One owner for the whole game visit; AR/HUD remounts cannot restart music or speech. */
export class ArenaAudio {
  private players = new Map<AudioAssetKey, AudioPlayerPort>();
  private subscriptions: { remove(): void }[] = [];
  private playerSubscriptions = new Map<AudioAssetKey, { remove(): void }>();
  private lastPlaybackState = new Map<AudioAssetKey, string>();
  private failed = new Set<AudioAssetKey>();
  private completed = new Set<string>();
  private match: ArenaMatch | null = null;
  private stopMatch: (() => void) | null = null;
  private voice: VoicePlayback | null = null;
  private titlePlayed = false;
  private titleVisible = false;
  private active = true;
  private landscape = true;
  private disposed = false;
  private musicVolume = 0.45;
  private musicVolumeCap = 0.45;
  private paired = false;
  private readonly createPlayer: (key: AudioAssetKey) => AudioPlayerPort;
  private readonly voiceMode: ArenaVoiceMode;
  private readonly onDiagnostic?: (message: string) => void;

  constructor(
    create: (key: AudioAssetKey) => AudioPlayerPort,
    musicVolumeCap = 0.45,
    options?: ArenaAudioOptions
  ) {
    this.createPlayer = create;
    this.voiceMode = options?.voiceMode === 'serialized' ? 'serialized' : 'dedicated';
    this.onDiagnostic = options?.onDiagnostic;
    this.musicVolumeCap = Number.isFinite(musicVolumeCap)
      ? Math.max(0, Math.min(1, musicVolumeCap))
      : 0.45;
    this.musicVolume = this.musicVolumeCap;
    try {
      for (const key of this.voiceMode === 'serialized' ? PERSISTENT_KEYS : ALL_KEYS)
        this.attachPlayer(key);
    } catch (error) {
      this.dispose();
      throw error;
    }
  }
  private reportDiagnostic(message: string) {
    this.onDiagnostic?.(message);
  }
  private attachPlayer(key: AudioAssetKey) {
    const player = this.createPlayer(key);
    player.volume = key === 'menu' || key === 'battle' ? this.musicVolumeCap : 1;
    player.loop = key === 'menu' || key === 'battle';
    this.players.set(key, player);
    const subscription = player.addListener('playbackStatusUpdate', (status) => {
      if (this.disposed) return;
      if (typeof status.playbackState === 'string')
        this.lastPlaybackState.set(key, normalizePlaybackState(status.playbackState));
      if (status.error) {
        this.failed.add(key);
        if (this.voice?.key === key) this.voice.failed = true;
        this.reportDiagnostic(`playback error ${key}: ${status.error}`);
      }
      const voice = this.voice;
      if (
        voice?.key === key &&
        voice.started &&
        status.didJustFinish &&
        status.currentTime >= voiceDuration(key as VoiceKey) - 0.1
      )
        this.finish(voice);
    });
    this.subscriptions.push(subscription);
    this.playerSubscriptions.set(key, subscription);
    return player;
  }
  /** Serialized mode keeps menu/battle and only one announcer player. */
  private activateSerializedVoice(key: VoiceKey) {
    if (this.voiceMode !== 'serialized') return;
    for (const existing of [...this.players.keys()]) {
      if (existing !== 'menu' && existing !== 'battle' && existing !== key)
        this.releaseVoicePlayer(existing);
    }
    if (this.players.has(key) || this.failed.has(key)) return;
    try {
      this.attachPlayer(key);
    } catch (error) {
      this.failed.add(key);
      this.reportDiagnostic(`voice create failed ${key}: ${errorMessage(error)}`);
    }
  }
  private releaseVoicePlayer(key: AudioAssetKey) {
    if (key === 'menu' || key === 'battle') return;
    const player = this.players.get(key);
    if (!player) return;
    this.players.delete(key);
    this.lastPlaybackState.delete(key);
    this.failed.delete(key);
    const subscription = this.playerSubscriptions.get(key);
    if (subscription) {
      this.playerSubscriptions.delete(key);
      const index = this.subscriptions.indexOf(subscription);
      if (index >= 0) this.subscriptions.splice(index, 1);
      try {
        subscription.remove();
      } catch (error) {
        this.reportDiagnostic(`voice unsubscribe failed ${key}: ${errorMessage(error)}`);
      }
    }
    try {
      player.pause();
    } catch (error) {
      this.reportDiagnostic(`voice pause failed ${key}: ${errorMessage(error)}`);
    }
    try {
      player.release();
    } catch (error) {
      this.reportDiagnostic(`voice release failed ${key}: ${errorMessage(error)}`);
    }
  }
  connect(match: ArenaMatch | null) {
    if (this.disposed || this.match === match) return;
    this.stopMatch?.();
    this.match?.setAudioAvailable(false);
    if (this.voice?.id !== 'title') this.cancelVoice();
    this.completed.clear();
    this.paired = false;
    this.match = match;
    match?.setAudioAvailable(true);
    match?.setAudioActive(this.active);
    this.stopMatch = match?.subscribe(() => this.reconcile()) ?? null;
    if (!match) {
      const battle = this.players.get('battle')!;
      battle.pause();
      void battle.seekTo(0).catch(() => this.failed.add('battle'));
    }
    this.reconcile();
  }
  environment(active: boolean, landscape: boolean, titleVisible: boolean) {
    this.active = active;
    this.landscape = landscape;
    this.titleVisible = titleVisible;
    this.match?.setAudioActive(active);
    this.reconcile();
  }
  private enabled() {
    const state = this.match?.getSnapshot();
    return (
      this.active &&
      this.landscape &&
      (!state ||
        (!state.orientationPaused &&
          state.stage !== 'paused' &&
          state.stage !== 'abandoned' &&
          (state.stage === 'lobby' || state.animationsRunning)))
    );
  }
  private mainEnabled() {
    const state = this.match?.getSnapshot();
    return !state || !this.paired || playsMainAudio(state.mode, state.mainAudioSource);
  }
  private cancelVoice() {
    if (this.voice) this.players.get(this.voice.key)?.pause();
    this.voice = null;
  }
  private startVoice(id: string, key: VoiceKey) {
    this.musicVolume = Math.min(0.15, this.musicVolumeCap);
    this.activateSerializedVoice(key);
    const voice: VoicePlayback = {
      id,
      key,
      elapsed: 0,
      doneAt: null,
      preparing: false,
      prepared: false,
      started: false,
      failed: this.failed.has(key) || !this.players.has(key),
    };
    this.voice = voice;
  }
  private prepareVoice(voice: VoicePlayback) {
    if (this.voiceMode === 'serialized' && !this.players.has(voice.key))
      this.activateSerializedVoice(voice.key);
    const player = this.players.get(voice.key);
    if (!player) {
      voice.failed = true;
      return;
    }
    if (voice.preparing || voice.prepared || voice.failed) return;
    // Media3 STATE_ENDED reports isLoaded false after a clip plays once. Seek anyway.
    const ended = this.lastPlaybackState.get(voice.key) === 'ended';
    if (!player.isLoaded && !ended) return;
    voice.preparing = true;
    const replayUnloaded = ended && !player.isLoaded;
    void player
      .seekTo(0)
      .then(() => {
        if (this.disposed) return;
        if (this.voice === voice) {
          voice.prepared = true;
          if (replayUnloaded) voice.allowUnloadedPlay = true;
        }
        this.reconcile();
      })
      .catch((error: unknown) => {
        if (this.voice === voice) voice.failed = true;
        this.reportDiagnostic(`seek failed ${voice.key}: ${errorMessage(error)}`);
      });
  }
  private finish(voice: VoicePlayback) {
    if (this.voice !== voice || voice.doneAt !== null) return;
    voice.doneAt = voice.elapsed;
    this.completed.add(voice.id);
    if (voice.id !== 'title') this.match?.announcementFinished(voice.id);
  }
  private reconcile() {
    if (this.disposed) return;
    const state = this.match?.getSnapshot();
    if (state?.peerConnected) this.paired = true;
    const cue = state?.announcement;
    if (this.voice && this.voice.id !== 'title' && this.voice.id !== cue?.id) this.cancelVoice();
    if (!this.voice && cue && !this.completed.has(cue.id)) {
      const key = announcementVoice(cue, state!.localFighter, state!.outcome);
      if (key && (cue.key === 'result' || this.mainEnabled())) this.startVoice(cue.id, key);
    }
    if (!this.voice && this.titleVisible && !this.titlePlayed && !this.match) {
      this.titlePlayed = true;
      this.startVoice('title', 'title');
    }
    const enabled = this.enabled();
    const musicEnabled =
      state?.stage === 'lobby'
        ? this.active && this.landscape && !state.localOrientationPaused
        : enabled;
    const music = state?.battleMusicStarted ? 'battle' : 'menu';
    for (const key of ['menu', 'battle'] as const) {
      const player = this.players.get(key)!;
      player.volume = this.musicVolume;
      const run = musicEnabled && this.mainEnabled() && key === music && !this.failed.has(key);
      if (run && player.isLoaded && !player.playing) player.play();
      else if (!run && player.playing) player.pause();
    }
    const voice = this.voice;
    if (voice) {
      this.prepareVoice(voice);
      const player = this.players.get(voice.key);
      const canPlay = !!player && (player.isLoaded || voice.allowUnloadedPlay === true);
      if (
        player &&
        enabled &&
        voice.prepared &&
        !voice.failed &&
        voice.doneAt === null &&
        canPlay
      ) {
        if (!player.playing) player.play();
        voice.started = true;
      } else if (player?.playing) player.pause();
    }
  }
  setMusicVolume(volume: number) {
    const cap = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 0.45;
    if (this.musicVolumeCap === cap) return;
    this.musicVolumeCap = cap;
    this.musicVolume = this.voice ? Math.min(0.15, this.musicVolumeCap) : this.musicVolumeCap;
    this.reconcile();
  }
  /** Active time only: backgrounding and game pauses preserve the voice and its buffer. */
  tick(dt: number) {
    if (this.disposed || !Number.isFinite(dt) || dt <= 0) return;
    if (this.enabled()) {
      const voice = this.voice;
      if (voice) {
        voice.elapsed += dt;
        if (
          (voice.failed && voice.elapsed >= voiceDuration(voice.key)) ||
          voice.elapsed >= voiceDuration(voice.key) + AUDIO_WATCHDOG
        )
          this.finish(voice);
        if (voice.doneAt !== null && voice.elapsed >= voice.doneAt + AUDIO_BUFFER)
          this.cancelVoice();
      }
      const target = this.voice ? Math.min(0.15, this.musicVolumeCap) : this.musicVolumeCap;
      this.musicVolume =
        target < this.musicVolume
          ? target
          : Math.min(target, this.musicVolume + (0.3 * dt) / AUDIO_BUFFER);
    }
    this.reconcile();
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stopMatch?.();
    this.match?.setAudioAvailable(false);
    this.voice = null;
    for (const subscription of this.subscriptions) subscription.remove();
    for (const player of this.players.values()) player.release();
    this.players.clear();
  }
}
