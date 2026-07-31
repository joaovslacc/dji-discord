import { Events, type Client, type VoiceState } from 'discord.js';
import type { GuildPlayerManager } from '../music/guild-player.js';
import { logger } from '../shared/logger/logger.js';

/**
 * Watches voice channel membership so the bot can:
 *  - auto-disconnect once it's left alone in a channel (empty-channel timeout)
 *  - cancel that timeout if someone rejoins in time
 *  - track being manually moved to a different channel by a server admin
 */
export function registerVoiceStateHandler(client: Client, players: GuildPlayerManager): void {
  client.on(Events.VoiceStateUpdate, (oldState: VoiceState, newState: VoiceState) => {
    const guildId = newState.guild.id;
    const player = players.get(guildId);
    if (!player || !player.voiceChannelId) return;

    if (newState.member?.id === client.user?.id) {
      if (newState.channelId && newState.channelId !== player.voiceChannelId) {
        logger.info(
          { guildId, channelId: newState.channelId },
          'Bot was moved to a different voice channel',
        );
        player.voiceChannelId = newState.channelId;
      }
      return;
    }

    const relevantChannelId = player.voiceChannelId;
    const enteredRelevant = newState.channelId === relevantChannelId;
    const leftRelevant =
      oldState.channelId === relevantChannelId && newState.channelId !== relevantChannelId;
    if (!enteredRelevant && !leftRelevant) return;

    const channel = newState.guild.channels.cache.get(relevantChannelId);
    if (!channel || !channel.isVoiceBased()) return;

    const humanMembers = channel.members.filter((member) => !member.user.bot);
    if (humanMembers.size === 0) {
      player.scheduleEmptyChannelDisconnect();
    } else {
      player.cancelEmptyChannelDisconnect();
    }
  });
}
