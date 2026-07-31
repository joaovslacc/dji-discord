import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import type { Command } from '../command.js';
import { env } from '../../config/environment.js';
import { AppError, QueueError } from '../../shared/errors/app-error.js';
import { buildQueueComponents, buildQueuePage } from '../../discord/components.js';

export const command: Command = {
  data: new SlashCommandBuilder().setName('queue').setDescription('Show the current queue'),

  async execute(interaction, ctx) {
    const guild = interaction.guild;
    if (!guild) throw new AppError('This command can only be used in a server.');

    const player = ctx.players.get(guild.id);
    if (!player || player.queue.isEmpty()) {
      throw new QueueError('The queue is empty.');
    }

    const { embed, page, totalPages } = buildQueuePage(player, 1, env.QUEUE_PAGE_SIZE);
    await interaction.reply({
      embeds: [embed],
      components: buildQueueComponents(guild.id, page, totalPages),
      flags: MessageFlags.Ephemeral,
    });
  },
};
