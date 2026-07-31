import { Events } from 'discord.js';
import { env } from './config/environment.js';
import { openDatabase } from './database/database.js';
import { createDiscordClient } from './discord/client.js';
import { loadCommands } from './discord/command-loader.js';
import { createBotContext } from './discord/context.js';
import { registerInteractionHandler } from './discord/interaction-handler.js';
import { registerVoiceStateHandler } from './discord/voice-state-handler.js';
import { PendingSearchRegistry } from './discord/search-selection.js';
import { logger } from './shared/logger/logger.js';

// Global safety nets: a single failed track, command, or promise must never
// take the whole bot down. Anything expected (bad user input, an
// unavailable video, a transient voice error) is caught much closer to its
// source as an AppError; these two handlers are the last resort for
// anything unexpected, and simply log it instead of crashing.
process.on('unhandledRejection', (reason) => {
  logger.error(
    { err: reason instanceof Error ? (reason.stack ?? reason.message) : String(reason) },
    'Unhandled promise rejection',
  );
});

process.on('uncaughtException', (error) => {
  logger.error({ err: error.stack ?? error.message }, 'Uncaught exception');
});

async function main(): Promise<void> {
  logger.info({ nodeEnv: env.NODE_ENV }, 'Starting DJiDJi music bot');

  const db = openDatabase(env.DATABASE_PATH);
  const pendingSearches = new PendingSearchRegistry();
  const ctx = createBotContext(db, pendingSearches);
  const commands = loadCommands();

  logger.info({ count: commands.size }, 'Loaded commands');

  const client = createDiscordClient();
  registerInteractionHandler(client, commands, ctx);
  registerVoiceStateHandler(client, ctx.players);

  client.once(Events.ClientReady, (readyClient) => {
    logger.info(
      { tag: readyClient.user.tag, guildCount: readyClient.guilds.cache.size },
      'Bot is ready',
    );
  });

  client.on(Events.Error, (error) => {
    logger.error({ err: error.message }, 'Discord client error');
  });

  await client.login(env.DISCORD_TOKEN);
}

main().catch((error: unknown) => {
  logger.error(
    { err: error instanceof Error ? (error.stack ?? error.message) : String(error) },
    'Fatal startup error',
  );
  process.exit(1);
});
