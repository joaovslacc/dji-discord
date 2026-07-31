import { Events, MessageFlags, type Client, type Collection, type Interaction } from 'discord.js';
import type { Command } from '../commands/command.js';
import type { BotContext } from './context.js';
import { AppError } from '../shared/errors/app-error.js';
import { errorEmbed } from './embeds.js';
import { logger } from '../shared/logger/logger.js';
import { handleButtonInteraction } from './button-handler.js';
import { handleSelectMenuInteraction } from './select-handler.js';
import { env } from '../config/environment.js';

export function registerInteractionHandler(
  client: Client,
  commands: Collection<string, Command>,
  ctx: BotContext,
): void {
  client.on(Events.InteractionCreate, (interaction: Interaction) => {
    void handleInteraction(interaction, commands, ctx);
  });
}

async function handleInteraction(
  interaction: Interaction,
  commands: Collection<string, Command>,
  ctx: BotContext,
): Promise<void> {
  try {
    if (interaction.isChatInputCommand()) {
      const command = commands.get(interaction.commandName);
      if (!command) {
        logger.warn({ command: interaction.commandName }, 'Unknown command invoked');
        return;
      }

      if (env.MUSIC_CHANNEL_NAME && interaction.inGuild()) {
        const channel = interaction.channel;
        const channelName = channel && 'name' in channel ? channel.name : undefined;
        if ((channelName ?? '').toLowerCase() !== env.MUSIC_CHANNEL_NAME.toLowerCase()) {
          await interaction.reply({
            embeds: [errorEmbed(`Use este comando no canal #${env.MUSIC_CHANNEL_NAME}.`)],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }
      }

      logger.info(
        {
          command: interaction.commandName,
          guildId: interaction.guildId,
          userId: interaction.user.id,
        },
        'Command executed',
      );
      await command.execute(interaction, ctx);
      return;
    }
    if (interaction.isButton()) {
      await handleButtonInteraction(interaction, ctx);
      return;
    }
    if (interaction.isStringSelectMenu()) {
      await handleSelectMenuInteraction(interaction, ctx);
      return;
    }
  } catch (error) {
    await reportError(interaction, error);
  }
}

async function reportError(interaction: Interaction, error: unknown): Promise<void> {
  const message =
    error instanceof AppError
      ? error.userMessage
      : 'Something went wrong while handling that action.';

  if (error instanceof AppError) {
    logger.info({ err: error.message }, 'Handled application error');
  } else {
    logger.error(
      { err: error instanceof Error ? (error.stack ?? error.message) : String(error) },
      'Unhandled interaction error',
    );
  }

  if (!interaction.isRepliable()) return;

  try {
    if (interaction.replied || interaction.deferred) {
      await interaction.followUp({ embeds: [errorEmbed(message)], flags: MessageFlags.Ephemeral });
    } else {
      await interaction.reply({ embeds: [errorEmbed(message)], flags: MessageFlags.Ephemeral });
    }
  } catch (err) {
    logger.warn({ err: (err as Error).message }, 'Failed to send error reply to interaction');
  }
}
