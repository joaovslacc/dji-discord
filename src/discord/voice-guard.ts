import type { GuildMember } from 'discord.js';
import type { GuildPlayer } from '../music/guild-player.js';
import { VoiceChannelError } from '../shared/errors/app-error.js';

/**
 * Enforces the two voice-channel rules that apply to every playback
 * command: the invoking member must be in a voice channel, and if the bot
 * is already connected somewhere, the member must be in that same channel
 * (the bot never auto-follows users to a different channel mid-playback).
 *
 * Returns the user's voice channel id on success.
 */
export function ensureVoiceAccess(
  member: GuildMember | null,
  player: GuildPlayer | undefined,
): string {
  const userChannelId = member?.voice.channelId;
  if (!userChannelId) {
    throw new VoiceChannelError('You need to be in a voice channel to do that.');
  }
  if (player?.voiceChannelId && player.voiceChannelId !== userChannelId) {
    throw new VoiceChannelError(
      `I'm already playing in <#${player.voiceChannelId}>. Join that channel to control playback.`,
    );
  }
  return userChannelId;
}

/**
 * Looser check for commands that only make sense once the bot is already
 * playing (pause/resume/skip/stop/etc): the user must be in the bot's
 * current channel. Throws if the bot isn't connected at all.
 */
export function ensureControlAccess(
  member: GuildMember | null,
  player: GuildPlayer | undefined,
): void {
  if (!player || !player.voiceChannelId) {
    throw new VoiceChannelError("I'm not currently in a voice channel.");
  }
  const userChannelId = member?.voice.channelId;
  if (!userChannelId) {
    throw new VoiceChannelError('You need to be in my voice channel to do that.');
  }
  if (userChannelId !== player.voiceChannelId) {
    throw new VoiceChannelError(`You need to be in <#${player.voiceChannelId}> to do that.`);
  }
}
