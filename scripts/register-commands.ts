import { REST, Routes } from 'discord.js';
import { env } from '../src/config/environment.js';
import { allCommands } from '../src/discord/command-loader.js';
import { logger } from '../src/shared/logger/logger.js';

/**
 * Registers (or updates) all slash commands with Discord.
 *
 * If DISCORD_DEV_GUILD_ID is set, commands are registered to that single
 * guild only, which propagates instantly — ideal for development. Otherwise
 * they're registered globally, which can take up to an hour to show up
 * everywhere.
 */
async function main(): Promise<void> {
  const rest = new REST().setToken(env.DISCORD_TOKEN);
  const body = allCommands.map((command) => command.data.toJSON());

  if (env.DISCORD_DEV_GUILD_ID) {
    await rest.put(
      Routes.applicationGuildCommands(env.DISCORD_CLIENT_ID, env.DISCORD_DEV_GUILD_ID),
      {
        body,
      },
    );
    logger.info(
      { count: body.length, guildId: env.DISCORD_DEV_GUILD_ID },
      'Registered guild-scoped slash commands',
    );
  } else {
    await rest.put(Routes.applicationCommands(env.DISCORD_CLIENT_ID), { body });
    logger.info(
      { count: body.length },
      'Registered global slash commands (may take up to an hour to propagate)',
    );
  }
}

main().catch((error: unknown) => {
  logger.error(
    { err: error instanceof Error ? (error.stack ?? error.message) : String(error) },
    'Failed to register slash commands',
  );
  process.exitCode = 1;
});
