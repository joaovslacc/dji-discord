import { MessageFlags, type StringSelectMenuInteraction } from 'discord.js';
import type { BotContext } from './context.js';
import { enqueueResolvedTrack } from './enqueue-helper.js';
import { infoEmbed, errorEmbed, successEmbed } from './embeds.js';
import { AppError } from '../shared/errors/app-error.js';
import { logger } from '../shared/logger/logger.js';

export async function handleSelectMenuInteraction(
  interaction: StringSelectMenuInteraction,
  ctx: BotContext,
): Promise<void> {
  const [prefix, token] = interaction.customId.split(':');
  if (prefix !== 'search_select' || !token) {
    await interaction.reply({
      embeds: [errorEmbed('This menu is no longer valid.')],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const pending = ctx.pendingSearches.get(token);
  if (!pending) {
    await interaction.update({
      embeds: [infoEmbed('Expired', 'This search selection has expired. Run /djplay again.')],
      components: [],
    });
    return;
  }

  if (interaction.user.id !== pending.userId) {
    await interaction.reply({
      embeds: [errorEmbed('Only the person who ran /djplay can choose a search result.')],
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  ctx.pendingSearches.consume(token);

  const index = Number.parseInt(interaction.values[0] ?? '0', 10);
  const chosen = pending.results[index];
  if (!chosen) {
    await interaction.update({
      embeds: [errorEmbed('That result is no longer available.')],
      components: [],
    });
    return;
  }

  await interaction.update({
    embeds: [infoEmbed('Loading…', `Fetching **${chosen.title}**…`)],
    components: [],
  });

  try {
    const guild = interaction.guild;
    if (!guild) throw new AppError('This can only be used in a server.');

    const result = await enqueueResolvedTrack({
      ctx,
      guildId: pending.guildId,
      voiceChannelId: pending.voiceChannelId,
      textChannel: interaction.channel!,
      adapterCreator: guild.voiceAdapterCreator,
      requestedBy: interaction.user.id,
      track: chosen,
      mode: pending.mode === 'play-next' ? 'next' : 'end',
    });

    await interaction.editReply({
      embeds: [
        successEmbed(
          result.startedPlaying
            ? `Now playing **${result.track.title}**. Check the panel in this channel.`
            : `Added **${result.track.title}** to the queue (position ${result.position}).`,
        ),
      ],
      components: [],
    });
  } catch (error) {
    const message = error instanceof AppError ? error.userMessage : 'Failed to play that track.';
    logger.error(
      { err: error instanceof Error ? error.message : String(error) },
      'search selection playback failed',
    );
    await interaction.editReply({ embeds: [errorEmbed(message)], components: [] });
  }
}
