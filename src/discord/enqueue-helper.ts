import type { TextBasedChannel } from 'discord.js';
import type { DiscordGatewayAdapterCreator } from '@discordjs/voice';
import type { BotContext } from './context.js';
import type { YoutubeTrackMetadata } from '../music/audio-source.js';
import type { Track, TrackInput } from '../music/queue-manager.js';

export interface EnqueueParams {
  ctx: BotContext;
  guildId: string;
  voiceChannelId: string;
  textChannel: TextBasedChannel;
  adapterCreator: DiscordGatewayAdapterCreator;
  requestedBy: string;
  track: YoutubeTrackMetadata;
  mode: 'end' | 'next' | number;
}

export interface EnqueueResult {
  track: Track;
  position: number;
  startedPlaying: boolean;
}

/**
 * Shared logic for turning resolved YouTube metadata into a playing/queued
 * track: gets (or creates) the guild's player, connects to voice if needed,
 * inserts into the queue at the requested spot, and kicks off playback if
 * nothing was already playing. Used by /djplay, /play-next, /play-position,
 * the search-result select menu, and /playlist play.
 */
export async function enqueueResolvedTrack(params: EnqueueParams): Promise<EnqueueResult> {
  const player = params.ctx.players.getOrCreate(params.guildId);
  player.textChannel = params.textChannel;
  player.connect({ channelId: params.voiceChannelId, adapterCreator: params.adapterCreator });

  const input: TrackInput = {
    videoId: params.track.videoId,
    title: params.track.title,
    url: params.track.url,
    durationSeconds: params.track.durationSeconds,
    thumbnailUrl: params.track.thumbnailUrl,
    author: params.track.author,
    requestedBy: params.requestedBy,
  };

  const wasEmpty = player.queue.isEmpty();

  let result: { track: Track; position: number };
  if (params.mode === 'next') {
    result = player.queue.addNext(input);
  } else if (params.mode === 'end') {
    result = player.queue.addToEnd(input);
  } else {
    result = player.queue.addAtPosition(params.mode, input);
  }

  await player.ensurePlaybackStarted();
  // ensurePlaybackStarted() only refreshes the dashboard when it actually
  // starts a track (queue was empty); when adding to an already-playing
  // queue, refresh explicitly so the new track shows up in the preview.
  await player.refreshDashboard();

  return { track: result.track, position: result.position, startedPlaying: wasEmpty };
}
