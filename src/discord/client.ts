import { Client, GatewayIntentBits } from 'discord.js';

/**
 * Required intents, kept to the minimum the bot actually needs:
 *  - Guilds: required for the client to cache guilds/channels at all and
 *    for slash commands to function.
 *  - GuildVoiceStates: required to join voice channels and to detect when
 *    a channel becomes empty (for auto-disconnect) or when a user moves
 *    the bot between channels.
 * No message content intent is requested since the bot never reads message
 * content — it is entirely slash-command driven.
 */
export function createDiscordClient(): Client {
  return new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates],
  });
}
