import {
  AudioPlayerStatus,
  createAudioPlayer,
  createAudioResource,
  NoSubscriberBehavior,
  StreamType,
  VoiceConnectionStatus,
  type AudioPlayer,
  type VoiceConnection,
} from '@discordjs/voice';
import type { ActionRowBuilder, ButtonBuilder, TextBasedChannel } from 'discord.js';
import type { DiscordGatewayAdapterCreator } from '@discordjs/voice';
import { createAudioStream, type AudioStreamHandle } from './audio-source.js';
import { GuildQueue, type Track } from './queue-manager.js';
import { connectToChannel, destroyConnection } from './voice-connection.js';
import { errorEmbed, warningEmbed } from '../discord/embeds.js';
import { buildDashboardPayload } from '../discord/components.js';
import { AudioSourceError } from '../shared/errors/app-error.js';
import { guildLogger } from '../shared/logger/logger.js';
import { Mutex } from '../shared/utils/mutex.js';
import { env } from '../config/environment.js';

export interface GuildPlayerOptions {
  guildId: string;
  maxQueueSize: number;
  emptyChannelTimeoutMs: number;
  idleQueueTimeoutMs: number;
  /** Called once this player has fully disconnected and should be discarded. */
  onDestroyed: () => void;
}

type AdvanceMode = 'skip' | null;

/**
 * Owns everything related to playback in a single guild: the queue, the
 * voice connection, the audio player, and the various timers that decide
 * when to auto-disconnect. All mutating operations run through a mutex so
 * that concurrent commands (two skips, a stop racing a track ending, etc.)
 * can never corrupt state.
 *
 * This is the only place that talks to @discordjs/voice; everything above
 * it (slash commands) only ever calls public methods here.
 */
export class GuildPlayer {
  readonly queue: GuildQueue;
  readonly guildId: string;

  private readonly audioPlayer: AudioPlayer;
  private readonly mutex = new Mutex();
  private readonly dashboardMutex = new Mutex();
  private readonly log;

  private voiceConnection: VoiceConnection | undefined;
  voiceChannelId: string | undefined;
  textChannel: TextBasedChannel | undefined;

  private currentStream: AudioStreamHandle | undefined;
  private pendingAdvanceMode: AdvanceMode = null;
  private destroyed = false;
  private dashboardMessageId: string | undefined;

  private emptyChannelTimer: NodeJS.Timeout | undefined;
  private idleQueueTimer: NodeJS.Timeout | undefined;

  constructor(private readonly options: GuildPlayerOptions) {
    this.guildId = options.guildId;
    this.queue = new GuildQueue(options.maxQueueSize);
    this.log = guildLogger(options.guildId);
    this.audioPlayer = createAudioPlayer({
      behaviors: { noSubscriber: NoSubscriberBehavior.Pause },
    });
    this.registerPlayerEvents();
  }

  private registerPlayerEvents(): void {
    this.audioPlayer.on(AudioPlayerStatus.Idle, () => {
      void this.mutex.run(() => this.onIdle());
    });
    this.audioPlayer.on('error', (error) => {
      this.log.warn({ err: error.message }, 'Audio player error; skipping track');
      void this.mutex.run(() => this.onTrackError(error));
    });
  }

  isConnected(): boolean {
    return this.voiceConnection?.state.status === VoiceConnectionStatus.Ready;
  }

  /** Joins (or re-uses an existing connection to) a voice channel. */
  connect(params: { channelId: string; adapterCreator: DiscordGatewayAdapterCreator }): void {
    if (this.voiceConnection && this.voiceChannelId === params.channelId) {
      return;
    }
    if (this.voiceConnection) {
      destroyConnection(this.voiceConnection);
    }
    this.voiceConnection = connectToChannel({
      guildId: this.guildId,
      channelId: params.channelId,
      adapterCreator: params.adapterCreator,
    });
    this.voiceConnection.subscribe(this.audioPlayer);
    this.voiceChannelId = params.channelId;

    this.voiceConnection.on(VoiceConnectionStatus.Destroyed, () => {
      if (!this.destroyed) {
        this.log.info('Voice connection destroyed unexpectedly; cleaning up player');
        void this.mutex.run(() => this.fullyDestroy('Disconnected from the voice channel.'));
      }
    });
  }

  private async safeSend(
    embed: ReturnType<typeof errorEmbed>,
    components: ActionRowBuilder<ButtonBuilder>[] = [],
  ): Promise<void> {
    try {
      if (this.textChannel && 'send' in this.textChannel) {
        await this.textChannel.send({ embeds: [embed], components });
      }
    } catch (err) {
      this.log.warn({ err: (err as Error).message }, 'Failed to send message to text channel');
    }
  }

  /**
   * Renders the current queue state into the persistent "control panel"
   * message (see discord/components.ts). Rather than editing a message in
   * place, the previous panel is deleted and a fresh one is sent, so it
   * always stays as the most recent message in the channel instead of
   * getting buried under whatever else people post while music plays.
   *
   * Runs through its own mutex (separate from the playback mutex) so two
   * near-simultaneous refreshes (e.g. a command and a button click) can
   * never race and leave two panels behind.
   */
  async refreshDashboard(): Promise<void> {
    if (!this.textChannel || !('send' in this.textChannel)) return;
    const channel = this.textChannel;

    return this.dashboardMutex.run(async () => {
      const payload = buildDashboardPayload(this);
      const previousMessageId = this.dashboardMessageId;
      this.dashboardMessageId = undefined;

      try {
        const sent = await channel.send(payload);
        this.dashboardMessageId = sent.id;
      } catch (err) {
        this.log.warn({ err: (err as Error).message }, 'Failed to send the dashboard message');
        // Restore the old id so a later refresh can still try to clean it up.
        this.dashboardMessageId = previousMessageId;
        return;
      }

      if (previousMessageId && 'messages' in channel) {
        const existing = await channel.messages.fetch(previousMessageId).catch(() => undefined);
        if (existing) {
          await existing.delete().catch((err: unknown) => {
            this.log.warn(
              { err: err instanceof Error ? err.message : String(err) },
              'Failed to delete the previous dashboard message',
            );
          });
        }
      }
    });
  }

  private stopCurrentStream(): void {
    this.currentStream?.stop();
    this.currentStream = undefined;
  }

  /** Starts playing whatever `queue.getCurrent()` returns, or handles an empty queue. */
  private async playCurrentTrack(): Promise<void> {
    const track = this.queue.getCurrent();
    if (!track) {
      await this.handleQueueEmpty();
      return;
    }

    this.clearIdleTimer();

    try {
      const handle = createAudioStream(track.url);
      this.currentStream = handle;
      const resource = createAudioResource(handle.stream, {
        inputType: StreamType.Raw,
        inlineVolume: true,
      });
      // Discord clients otherwise receive tracks at a level many people
      // find startlingly loud on the first play; tone it down by default
      // (configurable via DEFAULT_VOLUME) — listeners can always raise it
      // again from their own client's per-user volume slider.
      resource.volume?.setVolume(env.DEFAULT_VOLUME);
      this.audioPlayer.play(resource);
      if (this.queue.isPaused()) {
        // A pause carried over from before this track started (e.g. paused
        // while queue was mid-transition); keep it paused.
        this.audioPlayer.pause();
      }
      await this.refreshDashboard();
    } catch (error) {
      const message =
        error instanceof AudioSourceError
          ? error.userMessage
          : 'An unexpected error occurred while trying to play this track.';
      this.log.error(
        { err: (error as Error).message, videoId: track.videoId },
        'Failed to play track',
      );
      await this.safeSend(errorEmbed(`Skipping **${track.title}** — ${message}`));
      this.pendingAdvanceMode = null;
      const next = this.queue.advanceAfterFinish();
      if (!next) {
        await this.handleQueueEmpty();
      } else {
        await this.playCurrentTrack();
      }
    }
  }

  private async onIdle(): Promise<void> {
    if (this.destroyed) return;
    this.stopCurrentStream();
    const mode = this.pendingAdvanceMode;
    this.pendingAdvanceMode = null;
    const next = mode === 'skip' ? this.queue.skip() : this.queue.advanceAfterFinish();
    if (!next) {
      await this.handleQueueEmpty();
      return;
    }
    await this.playCurrentTrack();
  }

  private async onTrackError(_error: Error): Promise<void> {
    if (this.destroyed) return;
    this.stopCurrentStream();
    const track = this.queue.getCurrent();
    if (track) {
      await this.safeSend(
        errorEmbed(`Playback error on **${track.title}** — skipping to the next track.`),
      );
    }
    const next = this.queue.advanceAfterFinish();
    if (!next) {
      await this.handleQueueEmpty();
    } else {
      await this.playCurrentTrack();
    }
  }

  private async handleQueueEmpty(): Promise<void> {
    await this.refreshDashboard();
    this.scheduleIdleDisconnect();
  }

  /** Starts playback if nothing is currently playing (used after enqueueing the first track). */
  async ensurePlaybackStarted(): Promise<void> {
    return this.mutex.run(async () => {
      if (this.audioPlayer.state.status === AudioPlayerStatus.Idle && this.queue.getCurrent()) {
        await this.playCurrentTrack();
      }
    });
  }

  async skip(): Promise<Track | undefined> {
    return this.mutex.run(async () => {
      if (!this.queue.getCurrent()) {
        return undefined;
      }
      this.pendingAdvanceMode = 'skip';
      this.audioPlayer.stop(true);
      return this.queue.getUpcoming()[0];
    });
  }

  async skipTo(position: number): Promise<Track> {
    return this.mutex.run(async () => {
      const target = this.queue.skipTo(position);
      this.stopCurrentStream();
      this.pendingAdvanceMode = null;
      await this.playCurrentTrack();
      return target;
    });
  }

  pause(): boolean {
    if (this.audioPlayer.state.status !== AudioPlayerStatus.Playing) return false;
    this.audioPlayer.pause();
    this.queue.setPaused(true);
    return true;
  }

  resume(): boolean {
    if (this.audioPlayer.state.status !== AudioPlayerStatus.Paused) return false;
    this.audioPlayer.unpause();
    this.queue.setPaused(false);
    return true;
  }

  async stopAndClear(): Promise<void> {
    return this.mutex.run(async () => {
      await this.fullyDestroy(undefined);
    });
  }

  /** Tears everything down: stops audio, clears the queue, disconnects. */
  private async fullyDestroy(disconnectMessage: string | undefined): Promise<void> {
    if (this.destroyed) return;
    this.destroyed = true;
    this.pendingAdvanceMode = null;
    this.clearTimers();
    this.stopCurrentStream();
    try {
      this.audioPlayer.stop(true);
    } catch {
      // ignore
    }
    this.queue.clearAll();
    if (this.voiceConnection) {
      destroyConnection(this.voiceConnection);
      this.voiceConnection = undefined;
    }
    await this.refreshDashboard();
    if (disconnectMessage) {
      await this.safeSend(warningEmbed('Disconnected', disconnectMessage));
    }
    this.options.onDestroyed();
  }

  disconnectOnly(): void {
    void this.mutex.run(() => this.fullyDestroy(undefined));
  }

  private clearTimers(): void {
    this.clearEmptyChannelTimer();
    this.clearIdleTimer();
  }

  private clearIdleTimer(): void {
    if (this.idleQueueTimer) {
      clearTimeout(this.idleQueueTimer);
      this.idleQueueTimer = undefined;
    }
  }

  private scheduleIdleDisconnect(): void {
    this.clearIdleTimer();
    if (this.options.idleQueueTimeoutMs <= 0) return;
    this.idleQueueTimer = setTimeout(() => {
      void this.mutex.run(() =>
        this.fullyDestroy('The queue was empty for a while, so I left the voice channel.'),
      );
    }, this.options.idleQueueTimeoutMs);
  }

  private clearEmptyChannelTimer(): void {
    if (this.emptyChannelTimer) {
      clearTimeout(this.emptyChannelTimer);
      this.emptyChannelTimer = undefined;
    }
  }

  /** Called by the client's voiceStateUpdate listener when the bot's channel becomes empty. */
  scheduleEmptyChannelDisconnect(): void {
    if (this.emptyChannelTimer || this.options.emptyChannelTimeoutMs <= 0) return;
    this.emptyChannelTimer = setTimeout(() => {
      void this.mutex.run(() =>
        this.fullyDestroy('Everyone left the voice channel, so I disconnected.'),
      );
    }, this.options.emptyChannelTimeoutMs);
  }

  /** Called when someone (re)joins the bot's channel before the timer fires. */
  cancelEmptyChannelDisconnect(): void {
    this.clearEmptyChannelTimer();
  }
}

export interface GuildPlayerManagerOptions {
  maxQueueSize: number;
  emptyChannelTimeoutMs: number;
  idleQueueTimeoutMs: number;
}

/** Registry of one GuildPlayer per active guild. Guilds never share state. */
export class GuildPlayerManager {
  private readonly players = new Map<string, GuildPlayer>();

  constructor(private readonly options: GuildPlayerManagerOptions) {}

  get(guildId: string): GuildPlayer | undefined {
    return this.players.get(guildId);
  }

  getOrCreate(guildId: string): GuildPlayer {
    let player = this.players.get(guildId);
    if (!player) {
      player = new GuildPlayer({
        guildId,
        maxQueueSize: this.options.maxQueueSize,
        emptyChannelTimeoutMs: this.options.emptyChannelTimeoutMs,
        idleQueueTimeoutMs: this.options.idleQueueTimeoutMs,
        onDestroyed: () => this.players.delete(guildId),
      });
      this.players.set(guildId, player);
    }
    return player;
  }

  all(): GuildPlayer[] {
    return [...this.players.values()];
  }
}
